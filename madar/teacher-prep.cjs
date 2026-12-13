"use strict";
const {requireValue} = require("./lesson-studio.cjs");

async function resolveTeacherRelease(db, actor, args = {}) {
  requireValue(actor?.role === "teacher" && actor.owner, "forbidden", 403);
  const rooms = (actor.classes || []).map(c => String(c.id));

  if (args.classId !== undefined && args.classId !== null && String(args.classId).trim() !== "") {
    requireValue(rooms.includes(String(args.classId).trim()), "forbidden", 403);
  }
  requireValue(rooms.length > 0, "no-class", 404);

  if (args.release !== undefined && args.release !== null) {
    const seq = Number(args.release);
    requireValue(Number.isSafeInteger(seq) && seq > 0, "invalid", 400);
    const [r] = await db.all("SELECT * FROM studio_releases WHERE sequence=? AND owner=?", [seq, actor.owner]);
    requireValue(r, "release-not-found", 404);
    requireValue(rooms.includes(String(r.class_id)), "forbidden", 403);
    return r;
  }

  const targetClassId = args.classId !== undefined && args.classId !== null && String(args.classId).trim() !== ""
    ? String(args.classId).trim()
    : (rooms.length === 1 ? rooms[0] : "");
  requireValue(targetClassId && rooms.includes(targetClassId), "ambiguous-class", 409, {
    missing: "classId",
    message: "لطفاً مشخص کنید برای کدام کلاس آماده شود."
  });

  const rows = args.lesson
    ? await db.all("SELECT * FROM studio_releases WHERE class_id=? AND owner=? AND lesson=? ORDER BY sequence DESC LIMIT 1", [targetClassId, actor.owner, String(args.lesson)])
    : await db.all("SELECT * FROM studio_releases WHERE class_id=? AND owner=? ORDER BY sequence DESC LIMIT 1", [targetClassId, actor.owner]);
  requireValue(rows.length > 0, "no-published-lesson", 404, {
    message: "در این کلاس هنوز هیچ درس منتشرشده‌ای وجود ندارد."
  });
  return rows[0];
}

async function generateLessonPlan(db, actor, args = {}) {
  const rel = await resolveTeacherRelease(db, actor, args);
  const snapshot = JSON.parse(rel.content);
  const durationMinutes = args.durationMinutes !== undefined ? Number(args.durationMinutes) : 45;
  requireValue(Number.isInteger(durationMinutes) && durationMinutes >= 20 && durationMinutes <= 90, "invalid", 400);

  const warmMin = Math.max(3, Math.round(durationMinutes * 0.15));
  const teachMin = Math.max(6, Math.round(durationMinutes * 0.30));
  const pracMin = Math.max(6, Math.round(durationMinutes * 0.30));
  const diffMin = Math.max(3, Math.round(durationMinutes * 0.15));
  const closeMin = Math.max(2, durationMinutes - (warmMin + teachMin + pracMin + diffMin));

  const samplePrompts = (snapshot.questions || []).slice(0, 3).map(q => q.prompt);

  const sections = [
    {
      phase: "warm-up",
      title: "گرم‌کردن و مرور پیش‌نیاز",
      minutes: warmMin,
      activity: `با یک پرسش کوتاه روزمره دربارهٔ «${snapshot.title}» ذهن کلاس را درگیر کنید و پیش‌نیاز جلسهٔ قبل را در ${warmMin} دقیقه یادآوری کنید.`
    },
    {
      phase: "direct-instruction",
      title: "آموزش مستقیم با مثال عینی",
      minutes: teachMin,
      activity: `هدف درس («${snapshot.goal}») را با استفاده از متن تأییدشده و اشیای ملموس روی تخته توضیح دهید: ${String(snapshot.body || "").slice(0, 180)}`
    },
    {
      phase: "guided-practice",
      title: "تمرین هدایت‌شده با سؤال‌های تأییدشده",
      minutes: pracMin,
      activity: samplePrompts.length
        ? `سؤال‌های منتخب درس را مرحله‌به‌مرحله با مشارکت کلاس حل کنید: ${samplePrompts.join(" | ")}`
        : "دو مثال ساده را مرحله‌به‌مرحله روی تخته با مشارکت دانش‌آموزان حل کنید."
    },
    {
      phase: "differentiation",
      title: "تفکیک سطح (پایه / استاندارد / چالشی)",
      minutes: diffMin,
      activity: "گروه نیازمند همراهی با شکل/مهره مثال ساده‌تر حل کند؛ گروه استاندارد تمرین اصلی را انجام دهد؛ گروه مسلط یک مسئلهٔ معکوس یا توضیح دلیل بنویسد."
    },
    {
      phase: "closure-exit",
      title: "جمع‌بندی و آزمونک ۲ دقیقه‌ای پایان کلاس",
      minutes: closeMin,
      activity: "از هر دانش‌آموز بخواهید در یک جمله نکتهٔ اصلی درس را بگوید و به آزمونک کوتاه پایان کلاس پاسخ دهد."
    }
  ];

  return {
    release: rel.sequence,
    classId: String(rel.class_id),
    lessonId: rel.lesson,
    title: snapshot.title,
    goal: snapshot.goal,
    durationMinutes,
    materials: ["تخته و ماژیک رنگی", "مهره یا نوار کاغذی هم‌اندازه", "برگهٔ آزمونک ۲ دقیقه‌ای"],
    sections,
    teacherNotes: "در زمان تمرین هدایت‌شده، پیش از گفتن جواب نهایی، ابتدا استدلال دانش‌آموز را بشنوید و بخش درست فکرش را نام ببرید."
  };
}

async function generateRubric(db, actor, args = {}) {
  const rel = await resolveTeacherRelease(db, actor, args);
  const snapshot = JSON.parse(rel.content);
  const maxScore = args.maxScore !== undefined ? Number(args.maxScore) : 20;
  requireValue(Number.isInteger(maxScore) && maxScore >= 4 && maxScore <= 100, "invalid", 400);

  const baseWeight = Math.floor(maxScore / 4);
  const remainder = maxScore - baseWeight * 4;
  const weights = [baseWeight + remainder, baseWeight, baseWeight, baseWeight];

  const criteria = [
    {
      name: "درک مفهومی هدف درس",
      maxPoints: weights[0],
      levels: [
        {score: 4, label: "عالی (مسلط)", descriptor: `مفهوم «${snapshot.goal}» را کاملاً درست به کار می‌برد و دلیلش را توضیح می‌دهد.`},
        {score: 3, label: "خوب (در مسیر)", descriptor: "مفهوم اصلی را درک کرده و در بیشتر مثال‌ها درست عمل می‌کند."},
        {score: 2, label: "در حال رشد", descriptor: "با یک راهنمای کوچک یا مثال تصویری به مفهوم می‌رسد."},
        {score: 1, label: "نیازمند همراهی", descriptor: "هنوز بین مفهوم جدید و پیش‌نیاز آن دچار خطا می‌شود و نیاز به مثال عینی دارد."}
      ]
    },
    {
      name: "دقت در پاسخ و محاسبه",
      maxPoints: weights[1],
      levels: [
        {score: 4, label: "عالی (مسلط)", descriptor: "پاسخ‌ها دقیق، کامل و بدون خطای محاسباتی هستند."},
        {score: 3, label: "خوب (در مسیر)", descriptor: "روش درست است و فقط خطای جزئی در شمارش یا نوشتن دارد."},
        {score: 2, label: "در حال رشد", descriptor: "نیمی از گام‌ها درست است اما در مرحلهٔ پایانی خطا دارد."},
        {score: 1, label: "نیازمند همراهی", descriptor: "پاسخ بدون استفاده از روش درس یا با خطای پایه‌ای نوشته شده است."}
      ]
    },
    {
      name: "نمایش راه‌حل (شکل، مهره یا توضیح)",
      maxPoints: weights[2],
      levels: [
        {score: 4, label: "عالی (مسلط)", descriptor: "راه‌حل را با شکل، عدد یا جملهٔ روشن و منظم توضیح می‌دهد."},
        {score: 3, label: "خوب (در مسیر)", descriptor: "راه‌حل قابل پیگیری است اما توضیح یکی از گام‌ها کوتاه است."},
        {score: 2, label: "در حال رشد", descriptor: "فقط پاسخ نهایی را نوشته و با پرسش معلم می‌تواند توضیح دهد."},
        {score: 1, label: "نیازمند همراهی", descriptor: "هنوز نمی‌تواند گام اول را روی کاغذ یا شکل نشان دهد."}
      ]
    },
    {
      name: "پشتکار و اصلاح خطا در تلاش دوباره",
      maxPoints: weights[3],
      levels: [
        {score: 4, label: "عالی (مسلط)", descriptor: "بازخورد را می‌خواند و خطایش را مستقل اصلاح می‌کند."},
        {score: 3, label: "خوب (در مسیر)", descriptor: "با کمک یک سرنخ، تلاش دوباره را با موفقیت کامل می‌کند."},
        {score: 2, label: "در حال رشد", descriptor: "تلاش دوباره انجام می‌دهد اما به راهنمای مرحله‌به‌مرحله نیاز دارد."},
        {score: 1, label: "نیازمند همراهی", descriptor: "پس از اولین خطا متوقف می‌شود و نیازمند تشویق و گام کوچک است."}
      ]
    }
  ];

  return {
    release: rel.sequence,
    classId: String(rel.class_id),
    title: snapshot.title,
    goal: snapshot.goal,
    maxScore,
    criteria
  };
}

async function generateExitTicket(db, actor, args = {}) {
  const rel = await resolveTeacherRelease(db, actor, args);
  const snapshot = JSON.parse(rel.content);
  const count = args.count !== undefined ? Number(args.count) : 2;
  requireValue(Number.isInteger(count) && count >= 1 && count <= 3, "invalid", 400);

  const pool = Array.isArray(snapshot.questions) ? snapshot.questions : [];
  const purposes = ["check-core-concept", "check-common-error", "reflection"];
  const items = [];

  for (let i = 0; i < count; i++) {
    if (i < pool.length && i < 2) {
      items.push({
        idx: i + 1,
        prompt: pool[i].prompt,
        referenceAnswer: pool[i].answer,
        purpose: purposes[i]
      });
    } else {
      items.push({
        idx: i + 1,
        prompt: `در یک جمله بگو امروز از درس «${snapshot.title}» چه نکته‌ای یاد گرفتی یا کجا هنوز برایت سؤال است؟`,
        referenceAnswer: `اشاره به هدف درس: ${snapshot.goal}`,
        purpose: "reflection"
      });
    }
  }

  return {
    release: rel.sequence,
    classId: String(rel.class_id),
    title: `آزمونک ۲ دقیقه‌ای · ${snapshot.title}`,
    estimatedMinutes: 2,
    questions: items,
    quickCheckGuide: [
      "دستهٔ ۱ (تسلط): پاسخ درست و استدلال روشن ← آمادهٔ تمرین انتقال.",
      "دستهٔ ۲ (نیازمند مثال تازه): روش درست ولی خطای کوچک ← ۱ مثال کوتاه در شروع جلسهٔ بعد.",
      "دستهٔ ۳ (نیازمند همراهی): خطای مفهومی یا پاسخ سفید ← دعوت به گروه کوچک بازآموزی."
    ]
  };
}

async function groupStudentsSmart(db, actor, args = {}, roster = null) {
  requireValue(actor?.role === "teacher" && actor.owner, "forbidden", 403);
  const rooms = (actor.classes || []).map(c => String(c.id));
  const classId = args.classId !== undefined && args.classId !== null && String(args.classId).trim() !== ""
    ? String(args.classId).trim()
    : (rooms.length === 1 ? rooms[0] : "");
  requireValue(classId && rooms.includes(classId), "forbidden", 403);

  const strategy = args.strategy || "heterogeneous";
  requireValue(["heterogeneous", "homogeneous"].includes(strategy), "invalid", 400);

  const groupSize = args.groupSize !== undefined ? Number(args.groupSize) : 3;
  requireValue(Number.isInteger(groupSize) && groupSize >= 2 && groupSize <= 5, "invalid", 400);

  const rows = await db.all(
    "SELECT a.learner, a.name, COALESCE(v.score,CASE a.verdict WHEN 'correct' THEN 20 WHEN 'partial' THEN 10 WHEN 'incorrect' THEN 0 END) AS score FROM studio_progress a LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) JOIN studio_releases r ON a.release_id=r.sequence WHERE r.class_id=? AND r.owner=?",
    [classId, actor.owner]
  );

  const learnerMap = new Map();
  if (Array.isArray(roster)) {
    for (const r of roster) {
      learnerMap.set(String(r.id), {learner: String(r.id), name: r.name || String(r.id), scored: 0, scoreSum: 0});
    }
  }
  for (const row of rows) {
    const key = String(row.learner);
    if (!learnerMap.has(key)) {
      learnerMap.set(key, {learner: key, name: row.name || key, scored: 0, scoreSum: 0});
    }
    if (typeof row.score === "number") {
      learnerMap.get(key).scored++;
      learnerMap.get(key).scoreSum += row.score;
    }
  }

  const students = [...learnerMap.values()].map(s => {
    const masteryPercent = s.scored ? Math.round((s.scoreSum / (s.scored * 20)) * 100) : null;
    const tier = masteryPercent === null ? "support" : masteryPercent >= 80 ? "high" : masteryPercent >= 50 ? "mid" : "support";
    return {learner: s.learner, name: s.name, masteryPercent, tier};
  }).sort((a, b) => (b.masteryPercent ?? -1) - (a.masteryPercent ?? -1) || a.name.localeCompare(b.name));

  if (!students.length) {
    return {classId, strategy, groupSize, totalStudents: 0, groups: [], summaryFa: "هنوز دانش‌آموزی برای گروه‌بندی در این کلاس ثبت نشده است."};
  }

  const numGroups = Math.max(1, Math.ceil(students.length / groupSize));
  const buckets = Array.from({length: numGroups}, () => []);

  if (strategy === "heterogeneous") {
    // Snake draft so high, mid, and support students are evenly balanced across groups
    students.forEach((st, i) => {
      const round = Math.floor(i / numGroups);
      const pos = i % numGroups;
      const target = round % 2 === 0 ? pos : (numGroups - 1 - pos);
      buckets[target].push(st);
    });
  } else {
    // Homogeneous grouping by mastery tier/score
    students.forEach((st, i) => {
      buckets[Math.min(numGroups - 1, Math.floor(i / groupSize))].push(st);
    });
  }

  const groups = buckets.filter(b => b.length > 0).map((members, idx) => {
    const scored = members.filter(m => typeof m.masteryPercent === "number");
    const avg = scored.length ? Math.round(scored.reduce((a, b) => a + b.masteryPercent, 0) / scored.length) : null;
    const focusFa = strategy === "heterogeneous"
      ? "همیاری همسالان: دانش‌آموز مسلط توضیح می‌دهد و هم‌گروهی‌ها با شکل و مثال تمرین می‌کنند."
      : (avg !== null && avg >= 80 ? "ایستگاه چالشی و مسئلهٔ انتقال" : avg !== null && avg >= 50 ? "ایستگاه تمرین استاندارد و تثبیت" : "ایستگاه بازآموزی با معلم و مثال عینی");
    return {groupNumber: idx + 1, avgMasteryPercent: avg, focusFa, members};
  });

  const strategyFa = strategy === "heterogeneous" ? "ناهم‌سطح (همیاری همسالان)" : "هم‌سطح (آموزش متمایز)";
  return {
    classId,
    strategy,
    groupSize,
    totalStudents: students.length,
    groups,
    summaryFa: `${students.length} دانش‌آموز در ${groups.length} گروه با روش ${strategyFa} چیده شدند.`
  };
}

module.exports = {
  generateLessonPlan,
  generateRubric,
  generateExitTicket,
  groupStudentsSmart
};
