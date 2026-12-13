"use strict";
const {requireValue, field} = require("./lesson-studio.cjs");

const MASTERY_LEVELS = [
  {level: 0, code: "not_started", labelFa: "شروع‌نشده", points: 0},
  {level: 1, code: "attempted", labelFa: "تلاش‌شده", points: 25},
  {level: 2, code: "familiar", labelFa: "آشنا", points: 50},
  {level: 3, code: "proficient", labelFa: "مسلط", points: 80},
  {level: 4, code: "mastered", labelFa: "تسلط کامل", points: 100}
];

const CURRICULUM_UNITS = [
  {id: "u1-arithmetic", title: "عدد و جمع و تفریق", grade: 3, order: 1},
  {id: "u2-mult-div", title: "ضرب و تقسیم پایه", grade: 3, order: 2},
  {id: "u3-fractions", title: "کسرهای هم‌مخرج", grade: 3, order: 3},
  {id: "u4-geometry", title: "اندازه‌گیری و محیط", grade: 3, order: 4}
];

const CURRICULUM_SKILLS = [
  {
    id: "s1-place-value", unitId: "u1-arithmetic", title: "ارزش مکانی و شمارش تا ۱۰۰۰", prerequisites: [],
    diagnosticPool: [
      {prompt: "در عدد ۳۴۵، رقم دهگان کدام است؟", answers: ["4", "چهار"]},
      {prompt: "صدگانِ عدد ۷۲۱ چند است؟", answers: ["7", "هفت"]}
    ]
  },
  {
    id: "s2-add-sub-mental", unitId: "u1-arithmetic", title: "جمع و تفریق ذهنی", prerequisites: ["s1-place-value"],
    diagnosticPool: [
      {prompt: "حاصل ۲۷ + ۱۳ چند است؟", answers: ["40", "چهل"]},
      {prompt: "حاصل ۵۰ − ۱۸ چند است؟", answers: ["32", "سی و دو"]}
    ]
  },
  {
    id: "s3-equal-groups", unitId: "u2-mult-div", title: "گروه‌های مساوی و مفهوم ضرب", prerequisites: ["s2-add-sub-mental"],
    diagnosticPool: [
      {prompt: "۴ دستهٔ ۳ تایی مهره روی هم چند مهره می‌شود؟", answers: ["12", "دوازده", "12 مهره"]},
      {prompt: "حاصل ۶ × ۳ چند است؟", answers: ["18", "هجده"]}
    ]
  },
  {
    id: "s4-fair-sharing", unitId: "u2-mult-div", title: "تقسیم به‌عنوان تقسیم مساوی", prerequisites: ["s3-equal-groups"],
    diagnosticPool: [
      {prompt: "اگر ۱۵ سیب را به طور مساوی بین ۳ نفر تقسیم کنیم، به هر نفر چند سیب می‌رسد؟", answers: ["5", "پنج", "5 سیب"]},
      {prompt: "حاصل ۲۴ ÷ ۴ چند است؟", answers: ["6", "شش"]}
    ]
  },
  {
    id: "s5-read-fraction", unitId: "u3-fractions", title: "خواندن و نوشتن کسر از روی شکل", prerequisites: ["s4-fair-sharing"],
    diagnosticPool: [
      {prompt: "شکلی به ۴ قسمت مساوی تقسیم شده و ۳ قسمت آن رنگی است. این کسر را بنویس.", answers: ["3/4", "سه چهارم"]},
      {prompt: "از ۵ قسمت مساوی، ۲ قسمت رنگی است. کسر آن چیست؟", answers: ["2/5", "دو پنجم"]}
    ]
  },
  {
    id: "s6-compare-fraction", unitId: "u3-fractions", title: "مقایسهٔ کسرهای هم‌مخرج", prerequisites: ["s5-read-fraction"],
    diagnosticPool: [
      {prompt: "کدام کسر بزرگ‌تر است: ۲/۷ یا ۵/۷؟", answers: ["5/7", "پنج هفتم"]},
      {prompt: "کدام کسر کوچک‌تر است: ۱/۶ یا ۴/۶؟", answers: ["1/6", "یک ششم"]}
    ]
  },
  {
    id: "s7-add-fraction", unitId: "u3-fractions", title: "جمع و تفریق کسرهای هم‌مخرج", prerequisites: ["s6-compare-fraction"],
    diagnosticPool: [
      {prompt: "حاصل ۱/۵ + ۳/۵ چیست؟", answers: ["4/5", "چهار پنجم"]},
      {prompt: "حاصل ۵/۸ − ۲/۸ چیست؟", answers: ["3/8", "سه هشتم"]}
    ]
  },
  {
    id: "s8-perimeter", unitId: "u4-geometry", title: "اندازه‌گیری و محیط شکل‌ها", prerequisites: ["s2-add-sub-mental"],
    diagnosticPool: [
      {prompt: "محیط مربعی که هر ضلع آن ۵ سانتی‌متر است چند سانتی‌متر است؟", answers: ["20", "بیست", "20 سانتی متر"]},
      {prompt: "محیط مثلثی با ضلع‌های ۳، ۴ و ۵ چند است؟", answers: ["12", "دوازده"]}
    ]
  }
];

const skillById = new Map(CURRICULUM_SKILLS.map(s => [s.id, s]));

function normalizeToken(raw) {
  return String(raw || "")
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u200C/g, " ")
    .replace(/[۰-۹٠-٩]/g, c => String(c.charCodeAt(0) % 16))
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s+/g, " ");
}

function answersMatch(given, acceptedList) {
  const norm = normalizeToken(given);
  if (!norm) return false;
  return acceptedList.some(acc => normalizeToken(acc) === norm);
}

function getCurriculumGraph() {
  return {
    levels: MASTERY_LEVELS,
    units: CURRICULUM_UNITS.map(u => ({
      ...u,
      skills: CURRICULUM_SKILLS.filter(s => s.unitId === u.id).map(s => ({
        id: s.id,
        unitId: s.unitId,
        title: s.title,
        prerequisites: s.prerequisites
      }))
    }))
  };
}

function nextMasteryLevel(currentLevel, correctStreak, correct, mode) {
  if (mode === "diagnostic") {
    if (correct) return Math.max(currentLevel, currentLevel >= 2 ? 3 : 2);
    return currentLevel === 0 ? 1 : currentLevel;
  }
  if (mode === "unit-challenge") {
    if (correct) return Math.min(4, Math.max(3, currentLevel + 1));
    // Gentle mastery decay on challenge miss (never punitive down to 0)
    return currentLevel >= 3 ? currentLevel - 1 : Math.max(1, currentLevel);
  }
  // Standard practice mode
  if (!correct) return currentLevel === 0 ? 1 : currentLevel;
  if (currentLevel === 0) return 1;
  if (currentLevel === 1) return 2;
  if (currentLevel === 2) return correctStreak >= 2 ? 3 : 2;
  if (currentLevel === 3) return correctStreak >= 3 ? 4 : 3;
  return 4;
}

async function upsertSkillMastery(db, learner, skillId, {correct, mode = "practice", now = Date.now()}) {
  requireValue(skillById.has(skillId), "invalid", 400);
  const [existing] = await db.all(
    "SELECT level, points, attempts, correct_streak FROM studio_skill_mastery WHERE learner=? AND skill_id=?",
    [learner, skillId]
  );
  const prevLevel = existing ? Number(existing.level) : 0;
  const attempts = (existing ? Number(existing.attempts) : 0) + 1;
  const correctStreak = correct ? ((existing ? Number(existing.correct_streak) : 0) + 1) : 0;
  const newLevel = nextMasteryLevel(prevLevel, correctStreak, correct, mode);
  const meta = MASTERY_LEVELS[newLevel];

  await db.run(
    `INSERT INTO studio_skill_mastery(learner,skill_id,level,points,attempts,correct_streak,last_practiced_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?)
     ON CONFLICT(learner,skill_id) DO UPDATE SET
       level=excluded.level, points=excluded.points, attempts=excluded.attempts,
       correct_streak=excluded.correct_streak, last_practiced_at=excluded.last_practiced_at, updated_at=excluded.updated_at`,
    [learner, skillId, newLevel, meta.points, attempts, correctStreak, now, now]
  );
  return {skillId, previousLevel: prevLevel, newLevel, code: meta.code, labelFa: meta.labelFa, points: meta.points, attempts, correctStreak};
}

async function getLearningPath(db, actor, rawArgs = {}) {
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
    "SELECT skill_id, level, points, attempts, correct_streak, last_practiced_at FROM studio_skill_mastery WHERE learner=?",
    [targetLearner]
  );
  const bySkill = new Map(rows.map(r => [r.skill_id, r]));

  const skills = CURRICULUM_SKILLS.map(s => {
    const row = bySkill.get(s.id);
    const level = row ? Number(row.level) : 0;
    const meta = MASTERY_LEVELS[level];
    const missingPrereqs = s.prerequisites.filter(pid => {
      const pr = bySkill.get(pid);
      return (pr ? Number(pr.level) : 0) < 2; // requires at least 'familiar'
    });
    return {
      id: s.id,
      unitId: s.unitId,
      title: s.title,
      prerequisites: s.prerequisites,
      level,
      code: meta.code,
      labelFa: meta.labelFa,
      points: meta.points,
      attempts: row ? Number(row.attempts) : 0,
      unlocked: missingPrereqs.length === 0,
      missingPrerequisites: missingPrereqs
    };
  });

  const totalPoints = skills.reduce((acc, s) => acc + s.points, 0);
  const courseMasteryPercent = Math.round(totalPoints / skills.length);

  // Adaptive recommendation:
  // 1. Unlocked skills with level === 1 (attempted/gap) first
  // 2. Unlocked skills with level === 0 (ready to learn)
  // 3. Unlocked skills with level 2..3 (ready to push to mastered)
  const recommendedNext = skills
    .filter(s => s.unlocked && s.level < 4)
    .sort((a, b) => {
      const rank = lvl => (lvl === 1 ? 0 : lvl === 0 ? 1 : lvl === 2 ? 2 : 3);
      return rank(a.level) - rank(b.level);
    })
    .slice(0, 3)
    .map(s => ({
      skillId: s.id,
      title: s.title,
      level: s.level,
      labelFa: s.labelFa,
      reason: s.level === 1 ? "شکاف پیش‌نیاز شناسایی‌شده" : s.level === 0 ? "آمادهٔ شروع یادگیری" : "آمادهٔ ارتقا به تسلط کامل"
    }));

  const units = CURRICULUM_UNITS.map(u => {
    const uSkills = skills.filter(s => s.unitId === u.id);
    const uPct = Math.round(uSkills.reduce((a, b) => a + b.points, 0) / uSkills.length);
    return {id: u.id, title: u.title, masteryPercent: uPct, skills: uSkills};
  });

  return {
    learner: targetLearner,
    courseMasteryPercent,
    masteredCount: skills.filter(s => s.level === 4).length,
    totalSkills: skills.length,
    recommendedNext,
    units
  };
}

async function startDiagnostic(db, actor, rawArgs = {}) {
  requireValue(actor?.role === "student" && actor.owner, "forbidden", 403);
  const rooms = (actor.classes || []).map(c => String(c.id));
  const classId = rawArgs.classId !== undefined && rawArgs.classId !== null && String(rawArgs.classId).trim() !== ""
    ? String(rawArgs.classId).trim()
    : (rooms.length === 1 ? rooms[0] : "self");
  if (rooms.length > 0 && classId !== "self") {
    requireValue(rooms.includes(classId), "forbidden", 403);
  }

  let targetSkills = CURRICULUM_SKILLS;
  let unitId = null;
  if (rawArgs.unitId !== undefined && rawArgs.unitId !== null && String(rawArgs.unitId).trim() !== "") {
    unitId = String(rawArgs.unitId).trim();
    requireValue(CURRICULUM_UNITS.some(u => u.id === unitId), "invalid", 400);
    targetSkills = CURRICULUM_SKILLS.filter(s => s.unitId === unitId);
  }

  const now = Date.now();
  const diagId = "diag-" + now.toString(36) + "-" + Math.abs(Math.floor(Math.random() * 1e9)).toString(36);
  const questions = targetSkills.map((s, idx) => {
    const chosen = s.diagnosticPool[idx % s.diagnosticPool.length];
    return {idx, skillId: s.id, skillTitle: s.title, prompt: chosen.prompt, answers: chosen.answers};
  });

  await db.run(
    "INSERT INTO studio_diagnostics(id,learner,class_id,unit_id,status,questions,answers,created_at,completed_at) VALUES(?,?,?,?,'in_progress',?,'[]',?,NULL)",
    [diagId, String(actor.owner), classId, unitId, JSON.stringify(questions), now]
  );

  // Strip reference answers before returning to student!
  return {
    diagnosticId: diagId,
    unitId,
    status: "in_progress",
    totalItems: questions.length,
    items: questions.map(({idx, skillId, skillTitle, prompt}) => ({idx, skillId, skillTitle, prompt}))
  };
}

async function submitDiagnostic(db, actor, rawArgs = {}) {
  requireValue(actor?.role === "student" && actor.owner, "forbidden", 403);
  const diagId = field(String(rawArgs.diagnosticId || ""), 80);
  const [diag] = await db.all("SELECT * FROM studio_diagnostics WHERE id=?", [diagId]);
  requireValue(diag, "missing", 404);
  requireValue(diag.learner === String(actor.owner), "forbidden", 403);

  const questions = JSON.parse(diag.questions);
  if (diag.status === "completed") {
    const stored = JSON.parse(diag.answers);
    const pathData = await getLearningPath(db, actor, {});
    return {
      diagnosticId: diagId,
      status: "completed",
      deduplicated: true,
      ...stored,
      recommendedPath: pathData.recommendedNext
    };
  }

  const responses = rawArgs.responses;
  requireValue(Array.isArray(responses) && responses.length > 0 && responses.length <= questions.length, "invalid", 400);
  const respMap = new Map();
  for (const r of responses) {
    requireValue(r && Number.isInteger(r.idx) && r.idx >= 0 && r.idx < questions.length, "invalid", 400);
    respMap.set(r.idx, typeof r.answer === "string" ? r.answer.trim().slice(0, 200) : "");
  }

  const now = Date.now();
  const skillResults = [];
  let correctCount = 0;
  for (const q of questions) {
    const given = respMap.get(q.idx) || "";
    const correct = answersMatch(given, q.answers);
    if (correct) correctCount++;
    const updated = await upsertSkillMastery(db, String(actor.owner), q.skillId, {correct, mode: "diagnostic", now});
    skillResults.push({
      idx: q.idx,
      skillId: q.skillId,
      skillTitle: q.skillTitle,
      correct,
      newLevel: updated.newLevel,
      labelFa: updated.labelFa
    });
  }

  const scorePercent = Math.round((correctCount / questions.length) * 100);
  const gapsDetected = skillResults.filter(r => !r.correct).map(r => ({skillId: r.skillId, skillTitle: r.skillTitle}));
  const payload = {scorePercent, correctCount, totalItems: questions.length, skillResults, gapsDetected};

  await db.run(
    "UPDATE studio_diagnostics SET status='completed', answers=?, completed_at=? WHERE id=? AND status='in_progress'",
    [JSON.stringify(payload), now, diagId]
  );

  const pathData = await getLearningPath(db, actor, {});
  return {
    diagnosticId: diagId,
    status: "completed",
    deduplicated: false,
    ...payload,
    recommendedPath: pathData.recommendedNext
  };
}

async function recordSkillAttempt(db, actor, rawArgs = {}) {
  requireValue(actor?.role === "student" && actor.owner, "forbidden", 403);
  const skillId = field(String(rawArgs.skillId || ""), 64);
  requireValue(skillById.has(skillId), "invalid", 400);
  requireValue(typeof rawArgs.correct === "boolean", "invalid", 400);
  const mode = rawArgs.mode || "practice";
  requireValue(["practice", "unit-challenge"].includes(mode), "invalid", 400);

  const updated = await upsertSkillMastery(db, String(actor.owner), skillId, {correct: rawArgs.correct, mode});
  const pathData = await getLearningPath(db, actor, {});
  return {
    ...updated,
    courseMasteryPercent: pathData.courseMasteryPercent,
    recommendedNext: pathData.recommendedNext
  };
}

module.exports = {
  MASTERY_LEVELS,
  CURRICULUM_UNITS,
  CURRICULUM_SKILLS,
  getCurriculumGraph,
  getLearningPath,
  startDiagnostic,
  submitDiagnostic,
  recordSkillAttempt
};
