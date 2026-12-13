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
const mg = require("./mastery-graph.cjs");
const schema = require("./studio-schema.cjs");

test("گراف پیش‌نیازها، سطوح ۵گانهٔ تسلط و افت ملایم در چالش فصل", async () => {
  const sql = new DatabaseSync(":memory:");
  sql.exec(schema.content);
  const db = {
    all: (q, v) => sql.prepare(q).all(...v),
    run: (q, v) => sql.prepare(q).run(...v).changes
  };
  const student = {role: "student", owner: "s1", classes: [{id: "c1", name: "سوم الف"}]};

  const graph = mg.getCurriculumGraph();
  assert.equal(graph.levels.length, 5);
  assert.equal(graph.units.length, 4);

  // در ابتدا فقط s1-place-value باز است و s2-add-sub-mental قفل است
  const p0 = await mg.getLearningPath(db, student, {});
  const s1Init = p0.units[0].skills.find(s => s.id === "s1-place-value");
  const s2Init = p0.units[0].skills.find(s => s.id === "s2-add-sub-mental");
  assert.equal(s1Init.unlocked, true);
  assert.equal(s2Init.unlocked, false);
  assert.deepEqual(s2Init.missingPrerequisites, ["s1-place-value"]);

  // ارتقا در تمرین (0 -> 1 -> 2 -> 3) و سپس چالش فصل (3 -> 4 mastered)
  await mg.recordSkillAttempt(db, student, {skillId: "s1-place-value", correct: true, mode: "practice"}); // 1
  const lvl2 = await mg.recordSkillAttempt(db, student, {skillId: "s1-place-value", correct: true, mode: "practice"}); // 2
  assert.equal(lvl2.newLevel, 2);
  assert.equal(lvl2.code, "familiar");

  // حالا s2 باز شده است!
  const pAfterS1 = await mg.getLearningPath(db, student, {});
  assert.equal(pAfterS1.units[0].skills.find(s => s.id === "s2-add-sub-mental").unlocked, true);

  const lvl3 = await mg.recordSkillAttempt(db, student, {skillId: "s1-place-value", correct: true, mode: "practice"}); // 3
  assert.equal(lvl3.newLevel, 3);
  const lvl4 = await mg.recordSkillAttempt(db, student, {skillId: "s1-place-value", correct: true, mode: "unit-challenge"}); // 4
  assert.equal(lvl4.newLevel, 4);
  assert.equal(lvl4.code, "mastered");

  // خطا در چالش فصل فقط یک پله افت ملایم می‌دهد (4 -> 3، هرگز صفر نمی‌شود)
  const decayed = await mg.recordSkillAttempt(db, student, {skillId: "s1-place-value", correct: false, mode: "unit-challenge"});
  assert.equal(decayed.newLevel, 3);
  assert.equal(decayed.code, "proficient");
  sql.close();
});

test("آزمون سرتاسری HTTP: آزمون تشخیصی، یکتایی تحویل، مسیر تطبیقی، کنترل نقش و گفت‌وگو", async t => {
  const probe = http.createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "slvr-mastery-"));

  const child = spawn(process.execPath, [path.join(__dirname, "server.cjs")], {
    env: {...process.env, MADAR_PORT: String(port), MADAR_DATA_DIR: dataDir, CODESPACES: "false"},
    stdio: ["ignore", "pipe", "inherit"]
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, "exit");
      child.kill();
      await closed;
    }
    await fs.rm(dataDir, {recursive: true, force: true});
  });
  await Promise.race([once(child.stdout, "data"), once(child, "exit").then(() => { throw new Error("Server exited"); })]);

  const adminPass = (await fs.readFile(path.join(dataDir, "admin-first-login.txt"), "utf8")).split(/\r?\n/)[1];
  async function api(route, body, cookie) {
    const headers = {Origin: origin};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(origin + route, {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return {status: res.status, data: await res.json(), cookie: res.headers.get("set-cookie")?.split(";")[0] || null};
  }

  const adminCookie = (await api("/api/school/login", {username: "admin", password: adminPass})).cookie;
  const pass = "Mastery#2026!";
  for (const [username, name, role] of [
    ["teacher1", "معلم اول", "teacher"],
    ["teacher2", "معلم دوم", "teacher"],
    ["student1", "سارا", "student"],
    ["parent1", "مادر سارا", "parent"],
    ["parent2", "والد دیگر", "parent"]
  ]) assert.equal((await api("/api/school/create-user", {username, name, role, password: pass}, adminCookie)).status, 200);

  const users = (await api("/api/school/dashboard", undefined, adminCookie)).data.users;
  const idOf = u => users.find(x => x.username === u).id;
  await api("/api/school/create-class", {name: "سوم الف", teacher: idOf("teacher1")}, adminCookie);
  const c1 = (await api("/api/school/dashboard", undefined, adminCookie)).data.classes[0].id;
  await api("/api/school/enroll", {classId: c1, student: idOf("student1")}, adminCookie);
  await api("/api/school/link-parent", {parent: idOf("parent1"), student: idOf("student1")}, adminCookie);

  const t1Cookie = (await api("/api/school/login", {username: "teacher1", password: pass})).cookie;
  const t2Cookie = (await api("/api/school/login", {username: "teacher2", password: pass})).cookie;
  const s1Cookie = (await api("/api/school/login", {username: "student1", password: pass})).cookie;
  const p1Cookie = (await api("/api/school/login", {username: "parent1", password: pass})).cookie;
  const p2Cookie = (await api("/api/school/login", {username: "parent2", password: pass})).cookie;

  // ۱. گراف برنامهٔ درسی
  const graphRes = await api("/api/school/mastery/graph", undefined, s1Cookie);
  assert.equal(graphRes.status, 200);
  assert.equal(graphRes.data.units.length, 4);

  // ۲. شروع آزمون تشخیصی (فقط دانش‌آموز، بدون افشای پاسخ مرجع)
  assert.equal((await api("/api/school/mastery/diagnostic/start", {}, t1Cookie)).status, 403);
  const started = await api("/api/school/mastery/diagnostic/start", {unitId: "u1-arithmetic"}, s1Cookie);
  assert.equal(started.status, 201);
  assert.equal(started.data.totalItems, 2);
  assert.equal(started.data.items[0].answers, undefined);

  // ۳. تحویل پاسخ‌های تشخیصی: سؤال ۱ درست («۴») و سؤال ۲ غلط («۱۰») -> s2 به‌عنوان شکاف پیش‌نیاز پیشنهاد می‌شود
  const submitted = await api("/api/school/mastery/diagnostic/submit", {
    diagnosticId: started.data.diagnosticId,
    responses: [{idx: 0, answer: "۴"}, {idx: 1, answer: "۱۰"}]
  }, s1Cookie);
  assert.equal(submitted.status, 200);
  assert.equal(submitted.data.scorePercent, 50);
  assert.equal(submitted.data.deduplicated, false);
  assert.equal(submitted.data.gapsDetected.length, 1);
  assert.equal(submitted.data.gapsDetected[0].skillId, "s2-add-sub-mental");
  assert.equal(submitted.data.recommendedPath[0].skillId, "s2-add-sub-mental");

  // ارسال تکراری همان diagnosticId یکتاست و دوباره امتیاز را تغییر نمی‌دهد
  const resubmitted = await api("/api/school/mastery/diagnostic/submit", {
    diagnosticId: started.data.diagnosticId,
    responses: [{idx: 0, answer: "۴"}, {idx: 1, answer: "۳۲"}]
  }, s1Cookie);
  assert.equal(resubmitted.status, 200);
  assert.equal(resubmitted.data.deduplicated, true);
  assert.equal(resubmitted.data.scorePercent, 50);

  // ۴. بررسی دامنهٔ دسترسی مسیر یادگیری (دانش‌آموز، والد متصل، والد نامرتبط 403، معلم کلاس، معلم دیگر 403)
  assert.equal((await api("/api/school/mastery/path", undefined, s1Cookie)).status, 200);
  assert.equal((await api("/api/school/mastery/path", undefined, p1Cookie)).status, 200);
  assert.equal((await api("/api/school/mastery/path?learner=" + idOf("student1"), undefined, p2Cookie)).status, 403);
  assert.equal((await api("/api/school/mastery/path?learner=" + idOf("student1"), undefined, t1Cookie)).status, 200);
  assert.equal((await api("/api/school/mastery/path?learner=" + idOf("student1"), undefined, t2Cookie)).status, 403);

  // ۵. اجرای گفت‌وگویی بدون مصرف مدل
  const convDiag = await api("/api/tutor/conversation", {text: "آزمون تعیین سطح بده"}, s1Cookie);
  assert.equal(convDiag.status, 200);
  assert.equal(convDiag.data.toolResult.tool, "start_diagnostic_check");

  const convPath = await api("/api/tutor/conversation", {text: "مسیر یادگیری من چطوره؟"}, s1Cookie);
  assert.equal(convPath.status, 200);
  assert.equal(convPath.data.toolResult.tool, "get_skill_mastery_path");
  assert.ok(convPath.data.reply.text.includes("تسلط کل دوره"));
});
