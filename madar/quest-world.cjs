"use strict";
const {requireValue, field} = require("./lesson-studio.cjs");

const piiPattern = /(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|[0-9۰-۹٠-٩](?:[\s().+-]*[0-9۰-۹٠-٩]){7})/iu;
const faDigits = n => String(n).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]);

const ALLOWED_AVATARS = ["explorer-blue", "explorer-gold", "scientist-teal", "astronaut-violet", "artist-coral"];

const WORLD_ZONES = [
  {
    id: "z1-number-valley",
    title: "درهٔ عددها",
    bossName: "غولِ شمارشگر",
    requiredLevel: 1,
    skills: ["s1-place-value", "s2-add-sub-mental"],
    rewardBadge: "badge-number-valley"
  },
  {
    id: "z2-group-forest",
    title: "جنگل دسته‌ها",
    bossName: "نگهبان ضرب و تقسیم",
    requiredLevel: 2,
    skills: ["s3-equal-groups", "s4-fair-sharing"],
    rewardBadge: "badge-group-forest"
  },
  {
    id: "z3-fraction-island",
    title: "جزیرهٔ کسرها",
    bossName: "اژدهای کسرهای هم‌مخرج",
    requiredLevel: 3,
    skills: ["s5-read-fraction", "s6-compare-fraction", "s7-add-fraction"],
    rewardBadge: "badge-fraction-island"
  },
  {
    id: "z4-shape-citadel",
    title: "قلعهٔ شکل‌ها",
    bossName: "معمای قلعهٔ محیط",
    requiredLevel: 4,
    skills: ["s8-perimeter"],
    rewardBadge: "badge-shape-citadel"
  }
];

const COSMETIC_SHOP = [
  {id: "hat-wizard", title: "کلاه جادوگر ریاضی", costStars: 10},
  {id: "cape-starlight", title: "شنل ستاره‌ای", costStars: 15},
  {id: "pet-owl", title: "جغد دانا", costStars: 25},
  {id: "wand-prism", title: "چوب‌دستی منشوری", costStars: 30},
  {id: "crown-fraction", title: "تاج قهرمان کسرها", costStars: 40}
];

const zoneById = new Map(WORLD_ZONES.map(z => [z.id, z]));
const shopById = new Map(COSMETIC_SHOP.map(i => [i.id, i]));

function normalizeAnswer(raw) {
  return String(raw || "")
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u200C/g, " ")
    .replace(/[۰-۹٠-٩]/g, c => String(c.charCodeAt(0) % 16))
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s*(مهره|سیب|سانتی متر|سانتیمتر|تا|عدد)$/u, "")
    .replace(/\s+/g, " ")
    .trim();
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

function generateChallenge(skillId, difficulty, seed) {
  const rng = mulberry32(seed ^ (difficulty * 7919) ^ skillId.length * 41);
  if (skillId === "s1-place-value") {
    const h = randInt(rng, 1, 9), t = randInt(rng, 0, 9), o = randInt(rng, 0, 9);
    const num = h * 100 + t * 10 + o;
    return {
      skillId,
      prompt: `برای شکستن سپر ${faDigits(1)}، بگو رقم دهگانِ عدد ${faDigits(num)} چیست؟`,
      answer: String(t),
      hint: `عدد ${faDigits(num)} را به صدگان، دهگان و یکان جدا کن؛ رقم وسط دهگان است.`,
      visual: {type: "place-value", number: num, highlight: "دهگان"}
    };
  }
  if (skillId === "s2-add-sub-mental") {
    const a = randInt(rng, 8, 25 + difficulty * 15);
    const b = randInt(rng, 4, 15 + difficulty * 10);
    return {
      skillId,
      prompt: `طلسم جمع را بزن: حاصل ${faDigits(a)} + ${faDigits(b)} چند می‌شود؟`,
      answer: String(a + b),
      hint: "اول ده‌تایی‌ها را جمع کن، بعد یکی‌ها را به آن اضافه کن.",
      visual: {type: "number-line", start: a, delta: b}
    };
  }
  if (skillId === "s3-equal-groups") {
    const g = randInt(rng, 2, 4 + difficulty), n = randInt(rng, 2, 4 + difficulty);
    return {
      skillId,
      prompt: `${faDigits(g)} دستهٔ ${faDigits(n)} تایی ستاره روی هم چند ستاره می‌شود؟`,
      answer: String(g * n),
      hint: `عدد ${faDigits(n)} را ${faDigits(g)} بار با خودش جمع کن.`,
      visual: {type: "array-grid", rows: g, cols: n}
    };
  }
  if (skillId === "s4-fair-sharing") {
    const d = randInt(rng, 2, 4 + difficulty), q = randInt(rng, 2, 4 + difficulty);
    return {
      skillId,
      prompt: `${faDigits(d * q)} گوهر را مساوی بین ${faDigits(d)} دوست تقسیم کن. سهم هر نفر چند تاست؟`,
      answer: String(q),
      hint: `فکر کن چه عددی در ${faDigits(d)} ضرب شود تا ${faDigits(d * q)} به دست بیاید.`,
      visual: {type: "equal-share", total: d * q, groups: d}
    };
  }
  if (skillId === "s5-read-fraction") {
    const denom = randInt(rng, 3, 5 + difficulty), num = randInt(rng, 1, denom - 1);
    return {
      skillId,
      prompt: `نوار جادویی ${faDigits(denom)} تکهٔ مساوی دارد و ${faDigits(num)} تکه رنگی است. کسرش را بنویس.`,
      answer: `${num}/${denom}`,
      hint: "تعداد رنگی‌ها در صورت (بالا) و کل تکه‌های مساوی در مخرج (پایین).",
      visual: {type: "fraction-bar", total: denom, lit: num}
    };
  }
  if (skillId === "s6-compare-fraction") {
    const denom = randInt(rng, 4, 6 + difficulty);
    const a = randInt(rng, 1, denom - 2), b = randInt(rng, a + 1, denom - 1);
    return {
      skillId,
      prompt: `کدام طلسم قوی‌تر (بزرگ‌تر) است: ${faDigits(a)}/${faDigits(denom)} یا ${faDigits(b)}/${faDigits(denom)}؟`,
      answer: `${b}/${denom}`,
      hint: "چون مخرج‌ها برابرند، کسری بزرگ‌تر است که صورت بزرگ‌تری دارد.",
      visual: {type: "fraction-compare", denom, left: a, right: b}
    };
  }
  if (skillId === "s7-add-fraction") {
    const denom = randInt(rng, 4, 6 + difficulty);
    const a = randInt(rng, 1, denom - 2), b = randInt(rng, 1, denom - a);
    return {
      skillId,
      prompt: `دو کسر را ترکیب کن: ${faDigits(a)}/${faDigits(denom)} + ${faDigits(b)}/${faDigits(denom)} = ؟`,
      answer: `${a + b}/${denom}`,
      hint: "مخرج ثابت می‌ماند و فقط صورت‌ها را با هم جمع کن.",
      visual: {type: "fraction-add", denom, a, b}
    };
  }
  // s8-perimeter
  const w = randInt(rng, 3, 6 + difficulty * 2), h = randInt(rng, 2, 5 + difficulty * 2);
  return {
    skillId: "s8-perimeter",
    prompt: `محیط دروازهٔ مستطیلی با طول ${faDigits(w)} و عرض ${faDigits(h)} متر چند متر است؟`,
    answer: String(2 * (w + h)),
    hint: "طول هر چهار ضلع مستطیل (دو طول و دو عرض) را با هم جمع کن.",
    visual: {type: "polygon", shape: "rectangle", width: w, height: h}
  };
}

function levelFromXp(xp) {
  return 1 + Math.floor(Math.max(0, xp) / 100);
}

async function ensureProfile(db, learner) {
  const now = Date.now();
  await db.run(
    "INSERT OR IGNORE INTO studio_world_profiles(learner,avatar_id,companion_name,xp,level,stars,zone_id,unlocked_items,updated_at) VALUES(?,'explorer-blue','ژلی',0,1,0,'z1-number-valley','[\"badge-starter\"]',?)",
    [learner, now]
  );
  const [row] = await db.all("SELECT * FROM studio_world_profiles WHERE learner=?", [learner]);
  return {
    learner: row.learner,
    avatarId: row.avatar_id,
    companionName: row.companion_name,
    xp: Number(row.xp),
    level: Number(row.level),
    nextLevelXp: Number(row.level) * 100,
    stars: Number(row.stars),
    currentZone: row.zone_id,
    unlockedItems: JSON.parse(row.unlocked_items || "[]")
  };
}

function sanitizeQuestForStudent(row) {
  if (!row) return null;
  return {
    questId: row.id,
    zoneId: row.zone_id,
    encounterName: row.encounter_name,
    skillId: row.skill_id,
    difficulty: Number(row.difficulty),
    prompt: row.prompt,
    visual: JSON.parse(row.visual || "{}"),
    bossHp: Number(row.boss_hp),
    maxBossHp: Number(row.max_boss_hp),
    playerShields: Number(row.player_shields),
    status: row.status,
    attempts: Number(row.attempts),
    scaffoldsUsed: Number(row.scaffolds_used)
  };
}

async function getWorldState(db, actor, rawArgs = {}) {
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
    if (Array.isArray(actor.students)) {
      requireValue(actor.students.includes(targetLearner), "forbidden", 403);
    } else {
      const rooms = (actor.classes || []).map(c => String(c.id));
      requireValue(rooms.length > 0, "forbidden", 403);
      const placeholders = rooms.map(() => "?").join(",");
      const seen = await db.all(
        `SELECT 1 FROM studio_quest_runs WHERE learner=? AND class_id IN (${placeholders})
         UNION
         SELECT 1 FROM studio_answers WHERE learner=? AND class_id IN (${placeholders}) LIMIT 1`,
        [targetLearner, ...rooms, targetLearner, ...rooms]
      );
      requireValue(seen.length > 0, "forbidden", 403);
    }
  } else {
    requireValue(false, "forbidden", 403);
  }

  const profile = await ensureProfile(db, targetLearner);
  const victoryRows = await db.all(
    "SELECT zone_id, COUNT(*) AS wins FROM studio_quest_runs WHERE learner=? AND status='victory' GROUP BY zone_id",
    [targetLearner]
  );
  const winsByZone = new Map(victoryRows.map(r => [r.zone_id, Number(r.wins)]));
  const [activeRow] = await db.all(
    "SELECT * FROM studio_quest_runs WHERE learner=? AND status='active' ORDER BY created_at DESC LIMIT 1",
    [targetLearner]
  );

  const zones = WORLD_ZONES.map(z => ({
    id: z.id,
    title: z.title,
    bossName: z.bossName,
    requiredLevel: z.requiredLevel,
    unlocked: profile.level >= z.requiredLevel,
    victories: winsByZone.get(z.id) || 0,
    rewardBadge: z.rewardBadge
  }));

  return {
    profile,
    zones,
    shop: COSMETIC_SHOP.map(item => ({...item, owned: profile.unlockedItems.includes(item.id)})),
    activeQuest: sanitizeQuestForStudent(activeRow)
  };
}

async function customizeAvatar(db, actor, rawArgs = {}) {
  requireValue(actor?.role === "student" && actor.owner, "forbidden", 403);
  const learner = String(actor.owner);
  const profile = await ensureProfile(db, learner);
  const avatarId = rawArgs.avatarId !== undefined ? String(rawArgs.avatarId).trim() : profile.avatarId;
  requireValue(ALLOWED_AVATARS.includes(avatarId), "invalid", 400);
  const companionName = rawArgs.companionName !== undefined ? field(rawArgs.companionName, 24) : profile.companionName;
  requireValue(!piiPattern.test(companionName), "personal-info", 422);

  await db.run(
    "UPDATE studio_world_profiles SET avatar_id=?, companion_name=?, updated_at=? WHERE learner=?",
    [avatarId, companionName, Date.now(), learner]
  );
  return ensureProfile(db, learner);
}

async function startQuestEncounter(db, actor, rawArgs = {}) {
  requireValue(actor?.role === "student" && actor.owner, "forbidden", 403);
  const learner = String(actor.owner);
  const profile = await ensureProfile(db, learner);
  const zoneId = rawArgs.zoneId ? String(rawArgs.zoneId).trim() : profile.currentZone;
  const zone = zoneById.get(zoneId);
  requireValue(zone, "invalid", 400);
  requireValue(profile.level >= zone.requiredLevel, "zone-locked", 403, {
    requiredLevel: zone.requiredLevel,
    currentLevel: profile.level,
    message: `برای ورود به «${zone.title}» باید به سطح ${zone.requiredLevel} برسی.`
  });

  const [existing] = await db.all(
    "SELECT * FROM studio_quest_runs WHERE learner=? AND zone_id=? AND status='active' ORDER BY created_at DESC LIMIT 1",
    [learner, zoneId]
  );
  if (existing) {
    return {resumed: true, quest: sanitizeQuestForStudent(existing)};
  }

  const rooms = (actor.classes || []).map(c => String(c.id));
  const classId = rawArgs.classId ? String(rawArgs.classId) : (rooms.length === 1 ? rooms[0] : "world");
  const now = Date.now();
  const seed = rawArgs.seed !== undefined && Number.isSafeInteger(Number(rawArgs.seed)) ? Number(rawArgs.seed) : (now % 1_000_000);
  const difficulty = Math.min(3, Math.max(1, profile.level));
  const skillId = zone.skills[0];
  const challenge = generateChallenge(skillId, difficulty, seed);
  const questId = "qst-" + now.toString(36) + "-" + Math.abs(Math.floor(Math.random() * 1e6)).toString(36);

  await db.run(
    "INSERT INTO studio_quest_runs(id,learner,class_id,zone_id,encounter_name,skill_id,difficulty,seed,prompt,answer,visual,boss_hp,max_boss_hp,player_shields,status,attempts,scaffolds_used,created_at,completed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,3,3,3,'active',0,0,?,NULL)",
    [questId, learner, classId, zone.id, zone.bossName, skillId, difficulty, seed, challenge.prompt, challenge.answer, JSON.stringify(challenge.visual), now]
  );
  await db.run("UPDATE studio_world_profiles SET zone_id=?, updated_at=? WHERE learner=?", [zone.id, now, learner]);

  const [created] = await db.all("SELECT * FROM studio_quest_runs WHERE id=?", [questId]);
  return {resumed: false, quest: sanitizeQuestForStudent(created)};
}

async function castSpellAnswer(db, actor, rawArgs = {}) {
  requireValue(actor?.role === "student" && actor.owner, "forbidden", 403);
  const learner = String(actor.owner);
  const questId = field(String(rawArgs.questId || ""), 80);
  const givenAnswer = field(String(rawArgs.answer || ""), 100);

  const [quest] = await db.all("SELECT * FROM studio_quest_runs WHERE id=?", [questId]);
  requireValue(quest, "missing", 404);
  requireValue(quest.learner === learner, "forbidden", 403);
  requireValue(quest.status === "active", "quest-closed", 409);

  const zone = zoneById.get(quest.zone_id);
  const correct = normalizeAnswer(givenAnswer) === normalizeAnswer(quest.answer);
  const now = Date.now();
  const nextAttempts = Number(quest.attempts) + 1;

  if (!correct) {
    // Non-punitive: shields never drop below 1 (no game-over shame!), AI tutor steps in with a hint.
    const nextShields = Math.max(1, Number(quest.player_shields) - 1);
    const currentChallenge = generateChallenge(quest.skill_id, Number(quest.difficulty), Number(quest.seed));
    await db.run(
      "UPDATE studio_quest_runs SET player_shields=?, attempts=? WHERE id=?",
      [nextShields, nextAttempts, questId]
    );
    const [updated] = await db.all("SELECT * FROM studio_quest_runs WHERE id=?", [questId]);
    return {
      hit: false,
      victory: false,
      tutorHint: "استاد رضایی: " + currentChallenge.hint,
      quest: sanitizeQuestForStudent(updated)
    };
  }

  const nextBossHp = Math.max(0, Number(quest.boss_hp) - 1);
  if (nextBossHp === 0) {
    // Victory! Award XP + Stars + Zone Badge + Level up!
    const profile = await ensureProfile(db, learner);
    const rewardXp = 60;
    const rewardStars = 15;
    const newXp = profile.xp + rewardXp;
    const newLevel = levelFromXp(newXp);
    const newStars = profile.stars + rewardStars;
    const items = profile.unlockedItems.includes(zone.rewardBadge)
      ? profile.unlockedItems
      : [...profile.unlockedItems, zone.rewardBadge];

    await db.run(
      "UPDATE studio_quest_runs SET boss_hp=0, attempts=?, status='victory', completed_at=? WHERE id=?",
      [nextAttempts, now, questId]
    );
    await db.run(
      "UPDATE studio_world_profiles SET xp=?, level=?, stars=?, unlocked_items=?, updated_at=? WHERE learner=?",
      [newXp, newLevel, newStars, JSON.stringify(items), now, learner]
    );
    const [doneRow] = await db.all("SELECT * FROM studio_quest_runs WHERE id=?", [questId]);
    return {
      hit: true,
      victory: true,
      rewards: {xp: rewardXp, stars: rewardStars, badge: zone.rewardBadge, leveledUp: newLevel > profile.level, newLevel},
      celebrationFa: `آفرین قهرمان! «${zone.bossName}» شکست خورد و ${faDigits(rewardXp)} امتیاز تجربه و ${faDigits(rewardStars)} ستاره گرفتی!`,
      quest: sanitizeQuestForStudent(doneRow)
    };
  }

  // Boss still has HP -> roll next fresh challenge in the zone
  const nextSeed = Number(quest.seed) + 1;
  const nextSkill = zone.skills[(3 - nextBossHp) % zone.skills.length];
  const nextChallenge = generateChallenge(nextSkill, Number(quest.difficulty), nextSeed);
  await db.run(
    "UPDATE studio_quest_runs SET boss_hp=?, attempts=?, skill_id=?, seed=?, prompt=?, answer=?, visual=? WHERE id=?",
    [nextBossHp, nextAttempts, nextSkill, nextSeed, nextChallenge.prompt, nextChallenge.answer, JSON.stringify(nextChallenge.visual), questId]
  );
  const [nextRow] = await db.all("SELECT * FROM studio_quest_runs WHERE id=?", [questId]);
  return {
    hit: true,
    victory: false,
    battleMessageFa: `ضربهٔ عالی! ${faDigits(nextBossHp)} جان دیگر از «${zone.bossName}» باقی مانده است.`,
    quest: sanitizeQuestForStudent(nextRow)
  };
}

async function askBattleHint(db, actor, rawArgs = {}) {
  requireValue(actor?.role === "student" && actor.owner, "forbidden", 403);
  const questId = field(String(rawArgs.questId || ""), 80);
  const [quest] = await db.all("SELECT * FROM studio_quest_runs WHERE id=?", [questId]);
  requireValue(quest, "missing", 404);
  requireValue(quest.learner === String(actor.owner), "forbidden", 403);
  requireValue(quest.status === "active", "quest-closed", 409);

  const challenge = generateChallenge(quest.skill_id, Number(quest.difficulty), Number(quest.seed));
  const nextScaffolds = Number(quest.scaffolds_used) + 1;
  await db.run("UPDATE studio_quest_runs SET scaffolds_used=? WHERE id=?", [nextScaffolds, questId]);
  return {
    questId,
    scaffoldsUsed: nextScaffolds,
    hint: "استاد رضایی: " + challenge.hint,
    shieldPenalty: false
  };
}

async function unlockCosmeticItem(db, actor, rawArgs = {}) {
  requireValue(actor?.role === "student" && actor.owner, "forbidden", 403);
  const learner = String(actor.owner);
  const itemId = field(String(rawArgs.itemId || ""), 64);
  const item = shopById.get(itemId);
  requireValue(item, "missing", 404);

  const profile = await ensureProfile(db, learner);
  if (profile.unlockedItems.includes(itemId)) {
    return {unlocked: true, deduplicated: true, item, starsRemaining: profile.stars};
  }
  requireValue(profile.stars >= item.costStars, "insufficient-stars", 409, {
    required: item.costStars,
    available: profile.stars,
    message: `برای باز کردن «${item.title}» به ${item.costStars} ستاره نیاز داری.`
  });

  const nextStars = profile.stars - item.costStars;
  const nextItems = [...profile.unlockedItems, itemId];
  await db.run(
    "UPDATE studio_world_profiles SET stars=?, unlocked_items=?, updated_at=? WHERE learner=?",
    [nextStars, JSON.stringify(nextItems), Date.now(), learner]
  );
  return {unlocked: true, deduplicated: false, item, starsRemaining: nextStars};
}

module.exports = {
  WORLD_ZONES,
  COSMETIC_SHOP,
  ALLOWED_AVATARS,
  getWorldState,
  customizeAvatar,
  startQuestEncounter,
  castSpellAnswer,
  askBattleHint,
  unlockCosmeticItem
};
