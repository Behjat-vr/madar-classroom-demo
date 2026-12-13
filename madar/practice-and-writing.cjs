"use strict";
const {requireValue, field} = require("./lesson-studio.cjs");

const piiPattern = /(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|[0-9۰-۹٠-٩](?:[\s().+-]*[0-9۰-۹٠-٩]){7})/iu;
const faDigits = n => String(n).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]);

function normalize(raw) {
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

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

const SKILLS = [
  "s1-place-value",
  "s2-add-sub-mental",
  "s3-equal-groups",
  "s4-fair-sharing",
  "s5-read-fraction",
  "s6-compare-fraction",
  "s7-add-fraction",
  "s8-perimeter"
];

function buildProblem(skillId, difficulty, seed) {
  requireValue(SKILLS.includes(skillId), "invalid", 400);
  requireValue([1, 2, 3].includes(difficulty), "invalid", 400);
  requireValue(Number.isSafeInteger(seed) && seed >= 0 && seed <= 2_000_000_000, "invalid", 400);
  const rng = mulberry32(seed ^ (difficulty * 9973) ^ skillId.length * 31);

  if (skillId === "s1-place-value") {
    const hundreds = randInt(rng, 1, 9);
    const tens = randInt(rng, 0, 9);
    const ones = randInt(rng, 0, 9);
    const num = hundreds * 100 + tens * 10 + ones;
    const targetIdx = difficulty === 1 ? 1 : difficulty === 2 ? 0 : 2;
    const placeNames = ["صدگان", "دهگان", "یکان"];
    const digits = [hundreds, tens, ones];
    return {
      skillId, difficulty, seed,
      prompt: `در عدد ${faDigits(num)}، رقم ${placeNames[targetIdx]} کدام است؟`,
      answer: String(digits[targetIdx]),
      hint: `عدد ${faDigits(num)} را به سه ستون صدگان، دهگان و یکان جدا کن و رقم ستون ${placeNames[targetIdx]} را بخوان.`,
      visual: {type: "place-value", number: num, highlight: placeNames[targetIdx]}
    };
  }
  if (skillId === "s2-add-sub-mental") {
    const maxVal = difficulty === 1 ? 20 : difficulty === 2 ? 60 : 120;
    const a = randInt(rng, 5, maxVal);
    const b = randInt(rng, 3, Math.max(4, Math.floor(maxVal / 2)));
    const isSub = difficulty >= 2 && rng() > 0.5;
    const big = Math.max(a, b), small = Math.min(a, b);
    return {
      skillId, difficulty, seed,
      prompt: isSub ? `حاصل ${faDigits(big)} − ${faDigits(small)} چند است؟` : `حاصل ${faDigits(a)} + ${faDigits(b)} چند است؟`,
      answer: String(isSub ? big - small : a + b),
      hint: "ده‌تایی‌ها و یکی‌ها را جداگانه حساب کن و بعد با هم ترکیب کن.",
      visual: {type: "number-line", start: isSub ? big : a, delta: isSub ? -small : b}
    };
  }
  if (skillId === "s3-equal-groups") {
    const maxF = difficulty === 1 ? 5 : difficulty === 2 ? 7 : 9;
    const groups = randInt(rng, 2, maxF);
    const perGroup = randInt(rng, 2, maxF);
    return {
      skillId, difficulty, seed,
      prompt: `${faDigits(groups)} دستهٔ ${faDigits(perGroup)} تایی مهره روی هم چند مهره می‌شود؟`,
      answer: String(groups * perGroup),
      hint: `عدد ${faDigits(perGroup)} را ${faDigits(groups)} بار با هم جمع کن.`,
      visual: {type: "array-grid", rows: groups, cols: perGroup}
    };
  }
  if (skillId === "s4-fair-sharing") {
    const maxD = difficulty === 1 ? 4 : difficulty === 2 ? 6 : 9;
    const divisor = randInt(rng, 2, maxD);
    const quotient = randInt(rng, 2, maxD);
    const total = divisor * quotient;
    return {
      skillId, difficulty, seed,
      prompt: `اگر ${faDigits(total)} سیب را به طور مساوی بین ${faDigits(divisor)} نفر تقسیم کنیم، به هر نفر چند سیب می‌رسد؟`,
      answer: String(quotient),
      hint: `ببین چه عددی در ${faDigits(divisor)} ضرب شود تا ${faDigits(total)} به دست آید.`,
      visual: {type: "equal-share", total, groups: divisor}
    };
  }
  if (skillId === "s5-read-fraction") {
    const denom = randInt(rng, difficulty === 1 ? 3 : 4, difficulty === 3 ? 10 : 7);
    const num = randInt(rng, 1, denom - 1);
    return {
      skillId, difficulty, seed,
      prompt: `نواری به ${faDigits(denom)} قسمت مساوی تقسیم شده و ${faDigits(num)} قسمت آن رنگی است. کسر قسمت رنگی چیست؟`,
      answer: `${num}/${denom}`,
      hint: "تعداد قسمت‌های رنگی در صورت (بالا) و کل قسمت‌های مساوی در مخرج (پایین) نوشته می‌شود.",
      visual: {type: "fraction-bar", total: denom, lit: num}
    };
  }
  if (skillId === "s6-compare-fraction") {
    const denom = randInt(rng, 4, difficulty === 3 ? 12 : 8);
    const a = randInt(rng, 1, denom - 2);
    const b = randInt(rng, a + 1, denom - 1);
    const swapped = rng() > 0.5;
    const left = swapped ? b : a, right = swapped ? a : b;
    return {
      skillId, difficulty, seed,
      prompt: `کدام کسر بزرگ‌تر است: ${faDigits(left)}/${faDigits(denom)} یا ${faDigits(right)}/${faDigits(denom)}؟`,
      answer: `${b}/${denom}`,
      hint: "وقتی مخرج‌ها برابرند، کسری بزرگ‌تر است که صورت آن عدد بزرگ‌تری داشته باشد.",
      visual: {type: "fraction-compare", denom, left, right}
    };
  }
  if (skillId === "s7-add-fraction") {
    const denom = randInt(rng, 4, difficulty === 3 ? 12 : 8);
    const a = randInt(rng, 1, denom - 2);
    const b = randInt(rng, 1, denom - a);
    return {
      skillId, difficulty, seed,
      prompt: `حاصل ${faDigits(a)}/${faDigits(denom)} + ${faDigits(b)}/${faDigits(denom)} چیست؟`,
      answer: `${a + b}/${denom}`,
      hint: "در جمع کسرهای هم‌مخرج، مخرج ثابت می‌ماند و فقط صورت‌ها با هم جمع می‌شوند.",
      visual: {type: "fraction-add", denom, a, b}
    };
  }
  // s8-perimeter
  const w = randInt(rng, 2, difficulty === 1 ? 6 : 12);
  const h = randInt(rng, 2, difficulty === 1 ? 6 : 10);
  const perim = 2 * (w + h);
  return {
    skillId, difficulty, seed,
    prompt: `محیط مستطیلی با طول ${faDigits(w)} و عرض ${faDigits(h)} سانتی‌متر چند سانتی‌متر است؟`,
    answer: String(perim),
    hint: "محیط یعنی جمع طول همهٔ چهار ضلع مستطیل (دو طول و دو عرض).",
    visual: {type: "polygon", shape: "rectangle", width: w, height: h}
  };
}

function generateParametricQuestion(actor, rawArgs = {}) {
  const skillId = String(rawArgs.skillId || "s5-read-fraction");
  const difficulty = rawArgs.difficulty !== undefined ? Number(rawArgs.difficulty) : 1;
  const seed = rawArgs.seed !== undefined ? Number(rawArgs.seed) : Math.floor(Math.random() * 1_000_000);
  const p = buildProblem(skillId, difficulty, seed);
  // Reference answer is ONLY exposed to teachers, never to students!
  return {
    skillId: p.skillId,
    difficulty: p.difficulty,
    seed: p.seed,
    prompt: p.prompt,
    visual: p.visual,
    ...(actor?.role === "teacher" ? {referenceAnswer: p.answer} : {})
  };
}

function checkParametricAnswer(rawArgs = {}) {
  const skillId = String(rawArgs.skillId || "");
  const difficulty = rawArgs.difficulty !== undefined ? Number(rawArgs.difficulty) : 1;
  const seed = Number(rawArgs.seed);
  const answer = field(String(rawArgs.answer || ""), 100);
  const p = buildProblem(skillId, difficulty, seed);

  const normGiven = normalize(answer).replace(/\s*(مهره|سیب|سانتی متر|سانتیمتر|تا|عدد)$/u, "").trim();
  const correct = normGiven === normalize(p.answer);
  return {
    skillId: p.skillId,
    difficulty: p.difficulty,
    seed: p.seed,
    correct,
    verdict: correct ? "correct" : "incorrect",
    feedback: correct ? "آفرین! پاسخت کاملاً درست است." : p.hint
  };
}

async function coachWritingDraft(db, actor, rawArgs = {}) {
  requireValue(actor?.role === "student" && actor.owner, "forbidden", 403);
  const mode = rawArgs.mode || "math-reasoning";
  requireValue(["math-reasoning", "science-report", "short-essay"].includes(mode), "invalid", 400);
  const topic = field(rawArgs.topic, 140);
  const draft = field(rawArgs.draft, 1200);
  requireValue(!piiPattern.test(topic) && !piiPattern.test(draft), "personal-info", 422);

  const rooms = (actor.classes || []).map(c => String(c.id));
  const classId = rawArgs.classId ? String(rawArgs.classId) : (rooms.length === 1 ? rooms[0] : "self");
  if (rooms.length > 0 && classId !== "self") requireValue(rooms.includes(classId), "forbidden", 403);

  const clean = draft.normalize("NFKC").replace(/\u200C/g, " ");
  const words = clean.split(/\s+/).filter(Boolean);
  const hasReasoning = /(?:چون|زیرا|برای\s+اینکه|به\s+دلیل|بنابراین|پس\s+|نتیجه)/u.test(clean);
  const hasExample = /(?:مثلاً|مثلا|مثال|مثل|نمونه|نوار|مهره|آزمایش|مشاهده)/u.test(clean);
  const hasEnoughDetail = words.length >= 10;

  let score = 0;
  if (hasEnoughDetail) score++;
  if (hasReasoning) score++;
  if (hasExample) score++;

  const scoreBand = score >= 3 ? "strong" : score >= 1 ? "growing" : "starting";
  const strengths = [];
  const nextSteps = [];
  if (hasEnoughDetail) strengths.push("نوشته‌ات طول و توضیح مناسبی دارد");
  else nextSteps.push("یک جملهٔ کامل دیگر اضافه کن تا منظورت روشن‌تر شود");
  if (hasReasoning) strengths.push("از واژهٔ دلیل‌آوری (مثل «چون» یا «زیرا») استفاده کرده‌ای");
  else nextSteps.push("با کلمهٔ «چون» یا «زیرا» دلیل فکرت را بنویس");
  if (hasExample) strengths.push("مثال یا مشاهدهٔ مشخص آورده‌ای");
  else nextSteps.push("یک مثال کوتاه یا مشاهدهٔ عینی به نوشته‌ات اضافه کن");

  const feedback = (strengths.length ? "نقطهٔ قوت: " + strengths.join(" و ") + ". " : "") +
    (nextSteps.length ? "قدم بعدی برای بهتر شدن: " + nextSteps[0] + "." : "استدلالت کامل، روشن و مستند است!");

  const nextQuestion = !hasReasoning
    ? `می‌توانی با شروع «چون ...» دلیل اصلی حرفت دربارهٔ «${topic}» را در یک جمله بنویسی؟`
    : !hasExample
      ? `چه مثال ساده‌ای از کلاس یا خانه می‌توانی برای «${topic}» اضافه کنی؟`
      : "اگر بخواهی این متن را برای دوستت بخوانی، کدام کلمه را می‌توانی دقیق‌تر انتخاب کنی؟";

  const now = Date.now();
  const draftId = rawArgs.draftId ? field(String(rawArgs.draftId), 80) : ("wd-" + now.toString(36) + "-" + Math.abs(Math.floor(Math.random() * 1e6)).toString(36));
  const [prevRow] = await db.all("SELECT MAX(revision) AS maxRev FROM studio_writing_drafts WHERE id=? AND learner=?", [draftId, String(actor.owner)]);
  const revision = Number(prevRow?.maxRev || 0) + 1;

  await db.run(
    "INSERT INTO studio_writing_drafts(id,revision,class_id,learner,mode,topic,draft,feedback,score_band,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
    [draftId, revision, classId, String(actor.owner), mode, topic, draft, feedback, scoreBand, now]
  );

  return {
    draftId,
    revision,
    mode,
    topic,
    scoreBand,
    checklist: {hasEnoughDetail, hasReasoning, hasExample},
    feedback,
    nextQuestion,
    wroteForStudent: false
  };
}

async function getWritingHistory(db, actor, rawArgs = {}) {
  let targetLearner = "";
  if (actor.role === "student") {
    requireValue(actor.owner, "forbidden", 403);
    targetLearner = String(actor.owner);
  } else if (actor.role === "parent") {
    const children = (actor.children || []).map(String);
    targetLearner = rawArgs.learner ? String(rawArgs.learner).trim() : (children.length === 1 ? children[0] : "");
    requireValue(targetLearner && children.includes(targetLearner), "forbidden", 403);
  } else if (actor.role === "teacher") {
    targetLearner = field(String(rawArgs.learner || ""), 64);
  } else {
    requireValue(false, "forbidden", 403);
  }

  const drafts = await db.all(
    "SELECT id AS draftId, revision, class_id AS classId, mode, topic, draft, feedback, score_band AS scoreBand, created_at AS createdAt FROM studio_writing_drafts WHERE learner=? ORDER BY created_at DESC, revision DESC LIMIT 30",
    [targetLearner]
  );
  return {learner: targetLearner, drafts};
}

module.exports = {
  SKILLS,
  generateParametricQuestion,
  checkParametricAnswer,
  coachWritingDraft,
  getWritingHistory
};
