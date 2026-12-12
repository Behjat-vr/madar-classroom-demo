"use strict";
const {requireValue, field} = require("./lesson-studio.cjs");

const DAY_MS = 86_400_000;
const ALLOWED_ACTIVITIES = ["lesson", "practice", "homework", "review", "tutor-chat"];
const DEFAULT_WEEKLY_GOAL_MINUTES = 30;

function dayKey(ts) {
  // Use Tehran offset (+03:30) for consistent school-day bucketing without Node-only deps.
  const shifted = new Date(ts + 3.5 * 3_600_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildDaySlots(now, days) {
  const slots = [];
  for (let i = days - 1; i >= 0; i--) {
    slots.push(dayKey(now - i * DAY_MS));
  }
  return slots;
}

function computeNonPunitiveStreak(activeDaySet, now) {
  let streak = 0;
  let graceUsed = false;
  let graceDayProtected = false;
  for (let offset = 0; offset < 30; offset++) {
    const key = dayKey(now - offset * DAY_MS);
    if (activeDaySet.has(key)) {
      streak++;
    } else if (offset === 0) {
      // Today hasn't ended yet; don't break streak if yesterday was active.
      continue;
    } else if (!graceUsed) {
      // Allow 1 rest day without breaking the child's streak.
      graceUsed = true;
      graceDayProtected = true;
    } else {
      break;
    }
  }
  return {currentStreakDays: streak, graceDayProtected: graceDayProtected && streak > 0};
}

async function recordLearningTime(db, actor, rawArgs = {}) {
  requireValue(actor?.role === "student" && actor.owner, "forbidden", 403);
  const rooms = (actor.classes || []).map(c => String(c.id));
  const classId = rawArgs.classId !== undefined && rawArgs.classId !== null && String(rawArgs.classId).trim() !== ""
    ? String(rawArgs.classId).trim()
    : (rooms.length === 1 ? rooms[0] : "");
  requireValue(classId && rooms.includes(classId), "forbidden", 403);

  const activity = rawArgs.activity || "lesson";
  requireValue(ALLOWED_ACTIVITIES.includes(activity), "invalid", 400);

  const durationSec = Number(rawArgs.durationSec);
  requireValue(Number.isInteger(durationSec) && durationSec >= 1 && durationSec <= 3600, "invalid", 400);

  let releaseId = null;
  if (rawArgs.release !== undefined && rawArgs.release !== null) {
    requireValue(Number.isSafeInteger(rawArgs.release) && rawArgs.release > 0, "invalid", 400);
    releaseId = rawArgs.release;
  }

  const now = Date.now();
  let recordedAt = now;
  if (rawArgs.recordedAt !== undefined && rawArgs.recordedAt !== null) {
    const ts = Number(rawArgs.recordedAt);
    requireValue(Number.isSafeInteger(ts) && ts >= now - DAY_MS && ts <= now + 60_000, "invalid", 400);
    recordedAt = ts;
  }

  const sessionId = rawArgs.sessionId
    ? field(String(rawArgs.sessionId), 80)
    : ("ls-" + now.toString(36) + "-" + Math.abs(Math.floor(Math.random() * 1e9)).toString(36));

  const changes = await db.run(
    "INSERT OR IGNORE INTO studio_learning_sessions(id,class_id,learner,release_id,activity,duration_sec,recorded_at) VALUES(?,?,?,?,?,?,?)",
    [sessionId, classId, String(actor.owner), releaseId, activity, durationSec, recordedAt]
  );

  const stats = await getStudentLearningStats(db, actor, {days: 7, now});
  const todayKey = dayKey(now);
  const todayMinutes = stats.dailyMinutes.find(d => d.date === todayKey)?.minutes || 0;

  return {
    sessionId,
    recorded: changes === 1,
    deduplicated: changes === 0,
    classId,
    activity,
    durationSec,
    todayMinutes,
    weekMinutes: stats.totalMinutes,
    weeklyGoalMinutes: stats.weeklyGoalMinutes,
    goalProgressPercent: stats.goalProgressPercent
  };
}

async function setWeeklyGoal(db, actor, rawArgs = {}) {
  const targetMinutes = Number(rawArgs.targetMinutes);
  requireValue(Number.isInteger(targetMinutes) && targetMinutes >= 10 && targetMinutes <= 600, "invalid", 400);

  let learnerId = "";
  if (actor.role === "student") {
    requireValue(actor.owner, "forbidden", 403);
    learnerId = String(actor.owner);
  } else if (actor.role === "teacher") {
    learnerId = field(String(rawArgs.learner || ""), 64);
  } else {
    requireValue(false, "forbidden", 403);
  }

  const now = Date.now();
  await db.run(
    "INSERT INTO studio_weekly_goals(learner,target_minutes,updated_at) VALUES(?,?,?) ON CONFLICT(learner) DO UPDATE SET target_minutes=excluded.target_minutes, updated_at=excluded.updated_at",
    [learnerId, targetMinutes, now]
  );
  return {learner: learnerId, targetMinutes, updatedAt: now};
}

async function getStudentLearningStats(db, actor, rawArgs = {}) {
  const days = rawArgs.days !== undefined && rawArgs.days !== null ? Number(rawArgs.days) : 7;
  requireValue(Number.isInteger(days) && days >= 1 && days <= 30, "invalid", 400);
  const now = Number.isSafeInteger(rawArgs.now) && rawArgs.now > 0 ? rawArgs.now : Date.now();
  const since = now - days * DAY_MS;

  let targetLearner = "";
  if (actor.role === "student") {
    requireValue(actor.owner, "forbidden", 403);
    targetLearner = String(actor.owner);
  } else if (actor.role === "parent") {
    const children = (actor.children || []).map(String);
    targetLearner = rawArgs.learner ? String(rawArgs.learner).trim() : (children.length === 1 ? children[0] : "");
    requireValue(targetLearner && children.includes(targetLearner), "forbidden", 403);
  } else if (actor.role === "teacher") {
    const rooms = (actor.classes || []).map(c => String(c.id));
    requireValue(rooms.length > 0, "forbidden", 403);
    targetLearner = field(String(rawArgs.learner || ""), 64);
  } else {
    requireValue(false, "forbidden", 403);
  }

  const rows = await db.all(
    "SELECT activity, duration_sec, recorded_at FROM studio_learning_sessions WHERE learner=? AND recorded_at>=? ORDER BY recorded_at ASC",
    [targetLearner, now - 30 * DAY_MS]
  );
  const [goalRow] = await db.all("SELECT target_minutes FROM studio_weekly_goals WHERE learner=?", [targetLearner]);
  const weeklyGoalMinutes = Number(goalRow?.target_minutes || DEFAULT_WEEKLY_GOAL_MINUTES);

  const slots = buildDaySlots(now, days);
  const dailySec = Object.fromEntries(slots.map(d => [d, 0]));
  const byActivitySec = Object.fromEntries(ALLOWED_ACTIVITIES.map(a => [a, 0]));
  const activeDaySet = new Set();
  let totalSec = 0;
  let sessionCount = 0;

  for (const r of rows) {
    const k = dayKey(r.recorded_at);
    activeDaySet.add(k);
    if (r.recorded_at >= since) {
      totalSec += r.duration_sec;
      sessionCount++;
      if (Object.hasOwn(dailySec, k)) dailySec[k] += r.duration_sec;
      if (Object.hasOwn(byActivitySec, r.activity)) byActivitySec[r.activity] += r.duration_sec;
    }
  }

  const totalMinutes = Math.round(totalSec / 60);
  const byActivity = Object.fromEntries(
    Object.entries(byActivitySec).map(([k, v]) => [k, Math.round(v / 60)])
  );
  const dailyMinutes = slots.map(date => ({date, minutes: Math.round(dailySec[date] / 60)}));
  const goalProgressPercent = Math.min(200, Math.round((totalMinutes / weeklyGoalMinutes) * 100));
  const streak = computeNonPunitiveStreak(activeDaySet, now);

  return {
    learner: targetLearner,
    windowDays: days,
    totalMinutes,
    sessionCount,
    byActivity,
    dailyMinutes,
    weeklyGoalMinutes,
    goalProgressPercent,
    goalMet: totalMinutes >= weeklyGoalMinutes,
    activeDaysInWindow: dailyMinutes.filter(d => d.minutes > 0).length,
    ...streak
  };
}

async function getClassSnapshot(db, actor, rawArgs = {}, roster = null) {
  requireValue(actor?.role === "teacher" || actor?.role === "admin", "forbidden", 403);
  const rooms = (actor.classes || []).map(c => String(c.id));
  const classId = rawArgs.classId !== undefined && rawArgs.classId !== null && String(rawArgs.classId).trim() !== ""
    ? String(rawArgs.classId).trim()
    : (rooms.length === 1 ? rooms[0] : "");
  requireValue(classId && (actor.role === "admin" || rooms.includes(classId)), "forbidden", 403);

  const days = rawArgs.days !== undefined && rawArgs.days !== null ? Number(rawArgs.days) : 7;
  requireValue(Number.isInteger(days) && days >= 1 && days <= 30, "invalid", 400);
  const now = Number.isSafeInteger(rawArgs.now) && rawArgs.now > 0 ? rawArgs.now : Date.now();
  const since = now - days * DAY_MS;

  const sessionRows = await db.all(
    "SELECT learner, activity, duration_sec, recorded_at FROM studio_learning_sessions WHERE class_id=? AND recorded_at>=?",
    [classId, since]
  );
  const answerRows = await db.all(
    "SELECT a.learner, a.name, a.answered_at, COALESCE(v.verdict,a.verdict) AS verdict, COALESCE(v.score,CASE a.verdict WHEN 'correct' THEN 20 WHEN 'partial' THEN 10 WHEN 'incorrect' THEN 0 END) AS score FROM studio_progress a LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) JOIN studio_releases r ON a.release_id=r.sequence WHERE r.class_id=? AND a.answered_at>=?" + (actor.role === "teacher" ? " AND r.owner=?" : ""),
    actor.role === "teacher" ? [classId, since, actor.owner] : [classId, since]
  );
  const openEscalations = await db.all(
    "SELECT learner, category FROM studio_escalations WHERE class_id=? AND status='open'",
    [classId]
  );
  const goalRows = await db.all("SELECT learner, target_minutes FROM studio_weekly_goals", []);
  const goalMap = new Map(goalRows.map(g => [String(g.learner), Number(g.target_minutes)]));

  const slots = buildDaySlots(now, days);
  const trendMap = Object.fromEntries(slots.map(d => [d, {date: d, sec: 0, answers: 0}]));
  const learnerMap = new Map();

  if (Array.isArray(roster)) {
    for (const s of roster) {
      learnerMap.set(String(s.id), {
        learner: String(s.id),
        name: s.name || String(s.id),
        sec: 0,
        answers: 0,
        scored: 0,
        scoreSum: 0,
        correct: 0,
        pendingReviews: 0,
        openEscalations: 0
      });
    }
  }
  const ensureLearner = (id, name) => {
    const key = String(id);
    if (!learnerMap.has(key)) {
      learnerMap.set(key, {learner: key, name: name || key, sec: 0, answers: 0, scored: 0, scoreSum: 0, correct: 0, pendingReviews: 0, openEscalations: 0});
    } else if (name && learnerMap.get(key).name === key) {
      learnerMap.get(key).name = name;
    }
    return learnerMap.get(key);
  };

  let totalSec = 0;
  for (const s of sessionRows) {
    totalSec += s.duration_sec;
    ensureLearner(s.learner).sec += s.duration_sec;
    const k = dayKey(s.recorded_at);
    if (Object.hasOwn(trendMap, k)) trendMap[k].sec += s.duration_sec;
  }

  let totalScored = 0, totalScoreSum = 0, pendingReviewCount = 0;
  for (const a of answerRows) {
    const st = ensureLearner(a.learner, a.name);
    st.answers++;
    if (typeof a.score === "number") {
      st.scored++; st.scoreSum += a.score;
      totalScored++; totalScoreSum += a.score;
    }
    if (a.verdict === "correct") st.correct++;
    if (a.verdict === "review") { st.pendingReviews++; pendingReviewCount++; }
    const k = dayKey(a.answered_at);
    if (Object.hasOwn(trendMap, k)) trendMap[k].answers++;
  }

  for (const esc of openEscalations) {
    ensureLearner(esc.learner).openEscalations++;
  }

  const learners = [...learnerMap.values()].map(l => {
    const minutes = Math.round(l.sec / 60);
    const goal = goalMap.get(l.learner) || DEFAULT_WEEKLY_GOAL_MINUTES;
    const masteryPercent = l.scored ? Math.round((l.scoreSum / (l.scored * 20)) * 100) : null;
    const goalMet = minutes >= goal;
    let status = "on-track";
    if (l.openEscalations > 0 || (minutes === 0 && l.answers === 0) || (masteryPercent !== null && masteryPercent < 50)) {
      status = "needs-attention";
    } else if ((masteryPercent !== null && masteryPercent >= 85) || goalMet) {
      status = "excelling";
    }
    return {
      learner: l.learner,
      name: l.name,
      minutes,
      weeklyGoalMinutes: goal,
      goalMet,
      answers: l.answers,
      masteryPercent,
      pendingReviews: l.pendingReviews,
      openEscalations: l.openEscalations,
      status
    };
  });

  const activeLearners = learners.filter(l => l.minutes > 0 || l.answers > 0).length;
  const totalMinutes = Math.round(totalSec / 60);
  const avgMinutesPerLearner = learners.length ? Math.round(totalMinutes / learners.length) : 0;
  const masteryAveragePercent = totalScored ? Math.round((totalScoreSum / (totalScored * 20)) * 100) : null;

  const celebrations = learners.filter(l => l.status === "excelling").map(l => ({
    learner: l.learner, name: l.name, minutes: l.minutes, masteryPercent: l.masteryPercent
  }));
  const needsIntervention = learners.filter(l => l.status === "needs-attention").map(l => ({
    learner: l.learner, name: l.name, minutes: l.minutes, masteryPercent: l.masteryPercent, openEscalations: l.openEscalations
  }));

  const dailyTrend = slots.map(d => ({
    date: d,
    minutes: Math.round(trendMap[d].sec / 60),
    answers: trendMap[d].answers
  }));

  const summaryFa = `در ${days} روز اخیر: ${activeLearners} از ${learners.length} دانش‌آموز فعال، مجموع ${totalMinutes} دقیقه مطالعه، ${answerRows.length} پاسخ ثبت‌شده` +
    (masteryAveragePercent !== null ? ` با میانگین تسلط ${masteryAveragePercent}٪` : "") +
    (needsIntervention.length ? ` (${needsIntervention.length} نفر نیازمند همراهی).` : ".");

  return {
    classId,
    windowDays: days,
    overview: {
      totalLearners: learners.length,
      activeLearners,
      totalMinutes,
      avgMinutesPerLearner,
      totalAnswers: answerRows.length,
      masteryAveragePercent,
      pendingReviewCount,
      openEscalationsCount: openEscalations.length
    },
    dailyTrend,
    learners,
    celebrations,
    needsIntervention,
    summaryFa
  };
}

module.exports = {
  recordLearningTime,
  setWeeklyGoal,
  getStudentLearningStats,
  getClassSnapshot,
  dayKey,
  buildDaySlots
};
