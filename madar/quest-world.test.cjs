"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {spawn} = require("node:child_process");
const {DatabaseSync} = require("node:sqlite");
const schema = require("./studio-schema.cjs");
const questWorld = require("./quest-world.cjs");
const {dispatchTool} = require("./agent-tools.cjs");
const {parseStudioToolIntent, formatToolConversationReply} = require("./conversation.cjs");

function memoryDb() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(schema.content);
  return {
    sql,
    db: {
      all: (q, v) => sql.prepare(q).all(...v),
      run: (q, v) => sql.prepare(q).run(...v).changes
    }
  };
}

function solveVisual(v) {
  if (!v || typeof v !== "object") throw new Error("missing visual");
  if (v.type === "place-value") return String(Math.floor((v.number % 100) / 10));
  if (v.type === "number-line") return String(v.start + v.delta);
  if (v.type === "array-grid") return String(v.rows * v.cols);
  if (v.type === "equal-share") return String(v.total / v.groups);
  if (v.type === "fraction-bar") return `${v.lit}/${v.total}`;
  if (v.type === "fraction-compare") return `${Math.max(v.left, v.right)}/${v.denom}`;
  if (v.type === "fraction-add") return `${v.a + v.b}/${v.denom}`;
  if (v.type === "polygon") return String(2 * (v.width + v.height));
  throw new Error("unknown visual: " + v.type);
}

test("موتور دنیای یادگیری (Prodigy + AI): نبرد ۳ ضربه‌ای، راهنمایی بدون تنبیه، قفل سطح، فروشگاه غیرپولی و حریم نقش‌ها", async () => {
  const {sql, db} = memoryDb();
  const s1 = {role: "student", owner: "s1", name: "سارا", classes: [{id: "c1", name: "سوم الف"}]};
  const s2 = {role: "student", owner: "s2", name: "علی", classes: [{id: "c2", name: "سوم ب"}]};
  const p1 = {role: "parent", owner: "p1", children: ["s1"], classes: []};
  const p2 = {role: "parent", owner: "p2", children: ["s2"], classes: []};
  const t1 = {role: "teacher", owner: "t1", classes: [{id: "c1", name: "سوم الف"}], students: ["s1"]};
  const t2 = {role: "teacher", owner: "t2", classes: [{id: "c2", name: "سوم ب"}], students: ["s2"]};

  // ۱. وضعیت اولیهٔ نقشه و پروفایل
  const init = await questWorld.getWorldState(db, s1);
  assert.equal(init.profile.level, 1);
  assert.equal(init.profile.xp, 0);
  assert.equal(init.profile.stars, 0);
  assert.equal(init.zones.length, 4);
  assert.equal(init.zones[0].unlocked, true);
  assert.equal(init.zones[1].unlocked, false);
  assert.equal(init.activeQuest, null);

  // ۲. شخصی‌سازی آواتار + رد PII و آواتار نامعتبر
  const custom = await questWorld.customizeAvatar(db, s1, {avatarId: "scientist-teal", companionName: "فندق"});
  assert.equal(custom.avatarId, "scientist-teal");
  assert.equal(custom.companionName, "فندق");
  await assert.rejects(
    questWorld.customizeAvatar(db, s1, {avatarId: "hacked-avatar"}),
    {status: 400, message: "invalid"}
  );
  await assert.rejects(
    questWorld.customizeAvatar(db, s1, {companionName: "۰۹۱۲۱۲۳۴۵۶۷"}),
    {status: 422, message: "personal-info"}
  );

  // ۳. قفل منطقهٔ سطح ۲ در سطح ۱
  await assert.rejects(
    questWorld.startQuestEncounter(db, s1, {zoneId: "z2-group-forest"}),
    {status: 403, message: "zone-locked"}
  );

  // ۴. شروع نبرد در درهٔ اعداد (بدون افشای پاسخ مرجع)
  const started = await questWorld.startQuestEncounter(db, s1, {zoneId: "z1-number-valley", seed: 42});
  assert.equal(started.resumed, false);
  assert.equal(started.quest.bossHp, 3);
  assert.equal(started.quest.playerShields, 3);
  assert.equal(started.quest.answer, undefined);
  assert.ok(started.quest.visual && started.quest.visual.type);

  // شروع دوباره باید همان نبرد فعال را برگرداند (Idempotent resume)
  const resumed = await questWorld.startQuestEncounter(db, s1, {zoneId: "z1-number-valley"});
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.quest.questId, started.quest.questId);

  // دانش‌آموز دیگر نمی‌تواند روی نبرد s1 طلسم بزند
  await assert.rejects(
    questWorld.castSpellAnswer(db, s2, {questId: started.quest.questId, answer: "1"}),
    {status: 403, message: "forbidden"}
  );

  // ۵. خطای غیرتنبیهی + راهنمایی سقراطی استاد رضایی (سپر هرگز زیر ۱ نمی‌آید)
  const wrong1 = await questWorld.castSpellAnswer(db, s1, {questId: started.quest.questId, answer: "9999"});
  assert.equal(wrong1.hit, false);
  assert.equal(wrong1.victory, false);
  assert.equal(wrong1.quest.playerShields, 2);
  assert.ok(wrong1.tutorHint && wrong1.tutorHint.includes("استاد رضایی"));

  const wrong2 = await questWorld.castSpellAnswer(db, s1, {questId: started.quest.questId, answer: "9999"});
  assert.equal(wrong2.quest.playerShields, 1);
  const wrong3 = await questWorld.castSpellAnswer(db, s1, {questId: started.quest.questId, answer: "9999"});
  assert.equal(wrong3.quest.playerShields, 1); // هرگز باخت تنبیهی یا صفر نمی‌شود!

  // ۶. درخواست سرنخ وسط نبرد (بدون کسر سپر)
  const hint = await questWorld.askBattleHint(db, s1, {questId: started.quest.questId});
  assert.equal(hint.shieldPenalty, false);
  assert.equal(hint.scaffoldsUsed, 1);
  assert.ok(hint.hint.includes("استاد رضایی"));

  // ۷. سه طلسم درست پیاپی -> پیروزی، +۶۰ XP، +۱۵ ستاره و نشان درهٔ اعداد
  let currentQuest = started.quest;
  const hit1 = await questWorld.castSpellAnswer(db, s1, {questId: currentQuest.questId, answer: solveVisual(currentQuest.visual)});
  assert.equal(hit1.hit, true);
  assert.equal(hit1.victory, false);
  assert.equal(hit1.quest.bossHp, 2);
  currentQuest = hit1.quest;

  const hit2 = await questWorld.castSpellAnswer(db, s1, {questId: currentQuest.questId, answer: solveVisual(currentQuest.visual)});
  assert.equal(hit2.hit, true);
  assert.equal(hit2.victory, false);
  assert.equal(hit2.quest.bossHp, 1);
  currentQuest = hit2.quest;

  const win = await questWorld.castSpellAnswer(db, s1, {questId: currentQuest.questId, answer: solveVisual(currentQuest.visual)});
  assert.equal(win.hit, true);
  assert.equal(win.victory, true);
  assert.equal(win.quest.bossHp, 0);
  assert.equal(win.quest.status, "victory");
  assert.equal(win.rewards.xp, 60);
  assert.equal(win.rewards.stars, 15);
  assert.equal(win.rewards.badge, "badge-number-valley");

  // طلسم روی نبرد تمام‌شده -> 409
  await assert.rejects(
    questWorld.castSpellAnswer(db, s1, {questId: currentQuest.questId, answer: "1"}),
    {status: 409, message: "quest-closed"}
  );

  // ۸. فروشگاه غیرپولی (فقط با ستارهٔ ریاضی)
  const buyOk = await questWorld.unlockCosmeticItem(db, s1, {itemId: "hat-wizard"});
  assert.equal(buyOk.unlocked, true);
  assert.equal(buyOk.deduplicated, false);
  assert.equal(buyOk.starsRemaining, 5);

  // خرید تکراری Idempotent است و دوباره ستاره کم نمی‌کند
  const buyAgain = await questWorld.unlockCosmeticItem(db, s1, {itemId: "hat-wizard"});
  assert.equal(buyAgain.deduplicated, true);
  assert.equal(buyAgain.starsRemaining, 5);

  // آیتم گران‌تر از ستاره‌های موجود -> 409
  await assert.rejects(
    questWorld.unlockCosmeticItem(db, s1, {itemId: "crown-fraction"}),
    {status: 409, message: "insufficient-stars"}
  );

  // ۹. دسترسی والد و معلم (دامنهٔ مجاز vs 403)
  const parentView = await dispatchTool(db, p1, "get_quest_world_state", {});
  assert.equal(parentView.profile.xp, 60);
  assert.equal(parentView.zones[0].victories, 1);
  await assert.rejects(
    dispatchTool(db, p2, "get_quest_world_state", {learner: "s1"}),
    {status: 403, message: "forbidden"}
  );
  const teacherView = await dispatchTool(db, t1, "get_quest_world_state", {learner: "s1"});
  assert.equal(teacherView.profile.xp, 60);
  await assert.rejects(
    dispatchTool(db, t2, "get_quest_world_state", {learner: "s1"}),
    {status: 403, message: "forbidden"}
  );

  // ۱۰. تشخیص نیت گفت‌وگویی دانش‌آموز
  const mapIntent = parseStudioToolIntent("نقشه دنیای بازی من چطوره؟", "student");
  assert.equal(mapIntent.tool, "get_quest_world_state");
  const battleIntent = parseStudioToolIntent("بریم نبرد ریاضی!", "student", {classId: "c1"});
  assert.equal(battleIntent.tool, "start_quest_encounter");
  const replyText = formatToolConversationReply("get_quest_world_state", parentView);
  assert.ok(replyText.includes("۶۰") || replyText.includes("60"));

  sql.close();
});

test("مسیرهای HTTP دنیای بازی در سرور مدرسه (ثبت‌نام/ورود، نبرد، سرنخ، فروشگاه و جداسازی نقش‌ها)", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "madar-world-"));
  const probe = http.createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const {port} = probe.address();
  probe.close();
  await once(probe, "close");
  const origin = "http://127.0.0.1:" + port;
  const server = spawn(process.execPath, [path.join(__dirname, "server.cjs")], {
    env: {...process.env, MADAR_DATA_DIR: dir, MADAR_PORT: String(port)},
    stdio: ["ignore", "pipe", "pipe"]
  });
  let booted = false;
  let errLog = "";
  server.stdout.on("data", chunk => { if (String(chunk).includes(origin)) booted = true; });
  server.stderr.on("data", chunk => { errLog += String(chunk); });
  for (let i = 0; i < 80 && !booted; i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(booted, "school server did not start: " + errLog);

  try {
    const req = async (method, p, body, cookie = "") => {
      const res = await fetch(origin + p, {
        method,
        headers: {
          ...(body ? {"Content-Type": "application/json"} : {}),
          Origin: origin,
          ...(cookie ? {Cookie: cookie} : {})
        },
        body: body ? JSON.stringify(body) : undefined
      });
      const setCookie = res.headers.get("set-cookie")?.split(";")[0] || cookie;
      return {status: res.status, data: await res.json(), cookie: setCookie};
    };

    const bootText = await fs.readFile(path.join(dir, "admin-first-login.txt"), "utf8");
    const adminPass = bootText.trim().split(/\r?\n/)[1];
    const admin = await req("POST", "/api/school/login", {username: "admin", password: adminPass});
    assert.equal(admin.status, 200);

    // ساخت معلم، کلاس، دانش‌آموز و والد
    await req("POST", "/api/school/create-user", {username: "teach1", name: "معلم اول", role: "teacher", password: "Password123456!"}, admin.cookie);
    await req("POST", "/api/school/create-user", {username: "stu1", name: "سارا", role: "student", password: "Password123456!"}, admin.cookie);
    await req("POST", "/api/school/create-user", {username: "par1", name: "مادر سارا", role: "parent", password: "Password123456!"}, admin.cookie);
    const dash = await req("GET", "/api/school/dashboard", null, admin.cookie);
    const tId = dash.data.users.find(u => u.username === "teach1").id;
    const sId = dash.data.users.find(u => u.username === "stu1").id;
    const pId = dash.data.users.find(u => u.username === "par1").id;
    await req("POST", "/api/school/create-class", {name: "سوم الف", teacher: tId}, admin.cookie);
    const dash2 = await req("GET", "/api/school/dashboard", null, admin.cookie);
    const cId = dash2.data.classes[0].id;
    await req("POST", "/api/school/enroll", {classId: cId, student: sId}, admin.cookie);
    await req("POST", "/api/school/link-parent", {parent: pId, student: sId}, admin.cookie);

    const stu = await req("POST", "/api/school/login", {username: "stu1", password: "Password123456!"});
    const par = await req("POST", "/api/school/login", {username: "par1", password: "Password123456!"});
    const teach = await req("POST", "/api/school/login", {username: "teach1", password: "Password123456!"});

    const w0 = await req("GET", "/api/school/world/state", null, stu.cookie);
    assert.equal(w0.status, 200);
    assert.equal(w0.data.profile.level, 1);

    const qStart = await req("POST", "/api/school/world/quest/start", {zoneId: "z1-number-valley", seed: 7}, stu.cookie);
    assert.equal(qStart.status, 200);
    assert.equal(qStart.data.quest.answer, undefined);

    const qHint = await req("POST", "/api/school/world/quest/hint", {questId: qStart.data.quest.questId}, stu.cookie);
    assert.equal(qHint.status, 200);
    assert.equal(qHint.data.shieldPenalty, false);

    // زدن هر ۳ ضربه از مسیر HTTP
    let cur = qStart.data.quest;
    for (let i = 0; i < 3; i++) {
      const cast = await req("POST", "/api/school/world/quest/cast", {questId: cur.questId, answer: solveVisual(cur.visual)}, stu.cookie);
      assert.equal(cast.status, 200);
      assert.equal(cast.data.hit, true);
      cur = cast.data.quest;
    }
    assert.equal(cur.status, "victory");

    // والد و معلم وضعیت دنیای سارا را می‌بینند
    const parWorld = await req("GET", "/api/school/world/state", null, par.cookie);
    assert.equal(parWorld.status, 200);
    assert.equal(parWorld.data.profile.stars, 15);

    const teachWorld = await req("GET", "/api/school/world/state?learner=" + sId, null, teach.cookie);
    assert.equal(teachWorld.status, 200);
    assert.equal(teachWorld.data.profile.xp, 60);

    // والد نمی‌تواند به جای دانش‌آموز آواتار عوض کند -> 403
    const forbiddenAvatar = await req("POST", "/api/school/world/avatar", {avatarId: "explorer-gold"}, par.cookie);
    assert.equal(forbiddenAvatar.status, 403);
  } finally {
    server.kill();
    await once(server, "exit").catch(() => {});
    await fs.rm(dir, {recursive: true, force: true}).catch(() => {});
  }
});
