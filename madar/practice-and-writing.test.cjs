"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {spawn} = require("node:child_process");
const pw = require("./practice-and-writing.cjs");

test("ژنراتور پارامتریک در همهٔ ۸ مهارت: قطعی، دارای دادهٔ تصویری و مخفی‌ماندن پاسخ مرجع از دانش‌آموز", () => {
  const teacher = {role: "teacher", owner: "t1"};
  const student = {role: "student", owner: "s1"};
  for (const skillId of pw.SKILLS) {
    const tQ = pw.generateParametricQuestion(teacher, {skillId, difficulty: 2, seed: 42});
    const sQ = pw.generateParametricQuestion(student, {skillId, difficulty: 2, seed: 42});
    assert.equal(tQ.prompt, sQ.prompt);
    assert.ok(tQ.referenceAnswer);
    assert.equal(sQ.referenceAnswer, undefined);
    assert.ok(sQ.visual && typeof sQ.visual.type === "string");

    const okCheck = pw.checkParametricAnswer({skillId, difficulty: 2, seed: 42, answer: tQ.referenceAnswer});
    assert.equal(okCheck.correct, true);
    const badCheck = pw.checkParametricAnswer({skillId, difficulty: 2, seed: 42, answer: "99999"});
    assert.equal(badCheck.correct, false);
    assert.ok(!badCheck.feedback.includes(tQ.referenceAnswer));
  }
});

test("آزمون سرتاسری HTTP: تمرین پارامتریک، مربی نوشتن با نسخه‌بندی پیش‌نویس، فیلتر PII، دامنهٔ والد/معلم و گفت‌وگو", async t => {
  const probe = http.createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "slvr-pw-"));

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
  const pass = "Practice#2026!";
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

  // ۱. تولید و بررسی تمرین پارامتریک روی HTTP
  const tGen = await api("/api/school/practice/generate", {skillId: "s7-add-fraction", difficulty: 2, seed: 101}, t1Cookie);
  const sGen = await api("/api/school/practice/generate", {skillId: "s7-add-fraction", difficulty: 2, seed: 101}, s1Cookie);
  assert.equal(tGen.status, 200);
  assert.equal(sGen.status, 200);
  assert.ok(tGen.data.referenceAnswer);
  assert.equal(sGen.data.referenceAnswer, undefined);

  const chkOk = await api("/api/school/practice/check", {skillId: "s7-add-fraction", difficulty: 2, seed: 101, answer: tGen.data.referenceAnswer}, s1Cookie);
  assert.equal(chkOk.status, 200);
  assert.equal(chkOk.data.correct, true);

  // ۲. مربی نوشتن و استدلال: رد PII، ارتقا از نسخه ۱ (starting) به نسخه ۲ (strong)
  assert.equal((await api("/api/school/writing/coach", {
    mode: "short-essay", topic: "دوست من", draft: "شماره من ۰۹۱۲۱۲۳۴۵۶۷ است"
  }, s1Cookie)).status, 422);

  const v1 = await api("/api/school/writing/coach", {
    mode: "math-reasoning", topic: "مقایسه کسرها", draft: "سه چهارم بزرگ‌تر است."
  }, s1Cookie);
  assert.equal(v1.status, 200);
  assert.equal(v1.data.revision, 1);
  assert.equal(v1.data.scoreBand, "starting");
  assert.equal(v1.data.wroteForStudent, false);
  assert.ok(v1.data.nextQuestion.includes("چون"));

  const v2 = await api("/api/school/writing/coach", {
    draftId: v1.data.draftId,
    mode: "math-reasoning",
    topic: "مقایسه کسرها",
    draft: "سه چهارم از یک چهارم بزرگ‌تر است چون مخرج هر دو برابر است و در مثال نوار کسر سه قسمت رنگی از یک قسمت رنگی بیشتر می‌شود."
  }, s1Cookie);
  assert.equal(v2.status, 200);
  assert.equal(v2.data.revision, 2);
  assert.equal(v2.data.scoreBand, "strong");

  // ۳. تاریخچهٔ نوشتن با کنترل نقش دقیق (دانش‌آموز، والد متصل، والد نامرتبط 403، معلم کلاس، معلم دیگر 403)
  assert.equal((await api("/api/school/writing/history", undefined, s1Cookie)).data.drafts.length, 2);
  assert.equal((await api("/api/school/writing/history", undefined, p1Cookie)).data.drafts.length, 2);
  assert.equal((await api("/api/school/writing/history?learner=" + idOf("student1"), undefined, p2Cookie)).status, 403);
  assert.equal((await api("/api/school/writing/history?learner=" + idOf("student1"), undefined, t1Cookie)).data.drafts.length, 2);
  assert.equal((await api("/api/school/writing/history?learner=" + idOf("student1"), undefined, t2Cookie)).status, 403);

  // ۴. اجرای گفت‌وگویی تمرین پارامتریک بدون مصرف مدل
  const conv = await api("/api/tutor/conversation", {text: "یه تمرین تازه بساز سطح متوسط"}, s1Cookie);
  assert.equal(conv.status, 200);
  assert.equal(conv.data.toolResult.tool, "generate_parametric_practice");
  assert.equal(conv.data.toolResult.data.difficulty, 2);
});
