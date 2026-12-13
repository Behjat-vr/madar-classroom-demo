"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {spawn} = require("node:child_process");

test("جعبه ابزار معلم (اولویت ۳): طرح درس، روبریک، آزمونک ۲ دقیقه‌ای، گروه‌بندی هوشمند و کنترل نقش", async t => {
  const probe = http.createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "slvr-tprep-"));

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
  const pass = "PrepPass#2026!";
  for (const [username, name, role] of [
    ["teacher1", "معلم اول", "teacher"],
    ["teacher2", "معلم دوم", "teacher"],
    ["student1", "سارا", "student"],
    ["student2", "آرش", "student"],
    ["student3", "کیان", "student"],
    ["student4", "مینا", "student"]
  ]) assert.equal((await api("/api/school/create-user", {username, name, role, password: pass}, adminCookie)).status, 200);

  const users = (await api("/api/school/dashboard", undefined, adminCookie)).data.users;
  const idOf = u => users.find(x => x.username === u).id;
  await api("/api/school/create-class", {name: "سوم الف", teacher: idOf("teacher1")}, adminCookie);
  const c1 = (await api("/api/school/dashboard", undefined, adminCookie)).data.classes[0].id;
  for (const u of ["student1", "student2", "student3", "student4"]) {
    await api("/api/school/enroll", {classId: c1, student: idOf(u)}, adminCookie);
  }

  const t1Cookie = (await api("/api/school/login", {username: "teacher1", password: pass})).cookie;
  const t2Cookie = (await api("/api/school/login", {username: "teacher2", password: pass})).cookie;
  const s1Cookie = (await api("/api/school/login", {username: "student1", password: pass})).cookie;
  const s2Cookie = (await api("/api/school/login", {username: "student2", password: pass})).cookie;
  const s3Cookie = (await api("/api/school/login", {username: "student3", password: pass})).cookie;

  // انتشار درس تأییدشده با ۲ سؤال
  await api("/api/school/studio", {action: "save", kind: "question", id: "q1", rev: 0, content: {prompt: "دو به اضافهٔ سه چند است؟", answer: "۵"}}, t1Cookie);
  await api("/api/school/studio", {action: "save", kind: "question", id: "q2", rev: 0, content: {prompt: "سه به اضافهٔ چهار چند است؟", answer: "۷"}}, t1Cookie);
  await api("/api/school/studio", {action: "save", kind: "lesson", id: "l1", rev: 0, content: {
    title: "جمع مهره‌ها", goal: "جمع دو دسته مهره", body: "دو دسته را کنار هم بگذار و یکی‌یکی بشمار.",
    questions: ["q1", "q2"], modes: ["practice", "homework"]
  }}, t1Cookie);
  const prev = await api("/api/school/studio", {action: "preview", id: "l1", classId: c1}, t1Cookie);
  await api("/api/school/studio", {action: "publish", id: "l1", classId: c1, approved: true, signature: prev.data.signature}, t1Cookie);

  // سارا ۱۰۰٪، آرش ۵۰٪، کیان ۰٪، مینا بدون پاسخ
  await api("/api/school/studio", {action: "answer", release: 1, mode: "practice", idx: 0, answer: "۵"}, s1Cookie);
  await api("/api/school/studio", {action: "answer", release: 1, mode: "homework", idx: 1, answer: "۷"}, s1Cookie);
  await api("/api/school/studio", {action: "answer", release: 1, mode: "practice", idx: 0, answer: "۵"}, s2Cookie);
  await api("/api/school/studio", {action: "answer", release: 1, mode: "homework", idx: 1, answer: "۴"}, s2Cookie);
  await api("/api/school/studio", {action: "answer", release: 1, mode: "practice", idx: 0, answer: "۲"}, s3Cookie);

  // کنترل نقش: دانش‌آموز و معلم کلاس دیگر 403 می‌گیرند
  for (const r of ["lesson-plan", "rubric", "exit-ticket", "smart-groups"]) {
    assert.equal((await api("/api/school/teacher-prep/" + r, {classId: c1}, s1Cookie)).status, 403);
    assert.equal((await api("/api/school/teacher-prep/" + r, {classId: c1}, t2Cookie)).status, 403);
  }

  // ۱. طرح درس زمان‌بندی‌شده (مجموع دقایق دقیقاً برابر ۴۵)
  const plan = await api("/api/school/teacher-prep/lesson-plan", {classId: c1, durationMinutes: 45}, t1Cookie);
  assert.equal(plan.status, 200);
  assert.equal(plan.data.sections.length, 5);
  assert.equal(plan.data.sections.reduce((a, s) => a + s.minutes, 0), 45);

  // ۲. روبریک ۴سطحی (مجموع بارم معیارها دقیقاً برابر ۲۰)
  const rubric = await api("/api/school/teacher-prep/rubric", {classId: c1, maxScore: 20}, t1Cookie);
  assert.equal(rubric.status, 200);
  assert.equal(rubric.data.criteria.length, 4);
  assert.equal(rubric.data.criteria.reduce((a, c) => a + c.maxPoints, 0), 20);
  assert.equal(rubric.data.criteria[0].levels.length, 4);

  // ۳. آزمونک ۲ دقیقه‌ای پایان کلاس همراه با کلید معلم
  const exit = await api("/api/school/teacher-prep/exit-ticket", {classId: c1, count: 3}, t1Cookie);
  assert.equal(exit.status, 200);
  assert.equal(exit.data.estimatedMinutes, 2);
  assert.equal(exit.data.questions.length, 3);
  assert.equal(exit.data.questions[0].referenceAnswer, "۵");
  assert.equal(exit.data.questions[2].purpose, "reflection");

  // ۴. گروه‌بندی هوشمند ناهم‌سطح و هم‌سطح (شامل هر ۴ دانش‌آموز از جمله مینا با ۰ پاسخ)
  const het = await api("/api/school/teacher-prep/smart-groups", {classId: c1, strategy: "heterogeneous", groupSize: 2}, t1Cookie);
  assert.equal(het.status, 200);
  assert.equal(het.data.totalStudents, 4);
  assert.equal(het.data.groups.length, 2);
  // در ناهم‌سطح، قوی‌ترین (سارا ۱۰۰٪) با ضعیف‌ترین در یک گروه قرار می‌گیرد
  const g1Names = het.data.groups[0].members.map(m => m.name);
  assert.ok(g1Names.includes("سارا"));
  assert.ok(g1Names.includes("مینا") || g1Names.includes("کیان"));

  const hom = await api("/api/school/teacher-prep/smart-groups", {classId: c1, strategy: "homogeneous", groupSize: 2}, t1Cookie);
  assert.equal(hom.status, 200);
  assert.deepEqual(hom.data.groups[0].members.map(m => m.name), ["سارا", "آرش"]);

  // ۵. اجرای گفت‌وگویی بدون تماس با مدل بیرونی
  for (const [text, expectedTool] of [
    ["طرح درس همین درس را آماده کن", "generate_lesson_plan"],
    ["روبریک ارزیابی بساز", "generate_rubric"],
    ["آزمونک پایان کلاس بده", "generate_exit_ticket"],
    ["گروه‌بندی هوشمند هم‌سطح کلاس را انجام بده", "group_students_smart"]
  ]) {
    const conv = await api("/api/tutor/conversation", {text}, t1Cookie);
    assert.equal(conv.status, 200);
    assert.equal(conv.data.source, "agent-tool");
    assert.equal(conv.data.toolResult.tool, expectedTool);
  }
});
