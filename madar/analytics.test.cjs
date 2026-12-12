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
const analytics = require("./analytics.cjs");
const schema = require("./studio-schema.cjs");

test("استریک غیرتنبیهی با یک روز استراحت (Grace Day) و محافظت در برابر دستکاری زمان", async () => {
  const sql = new DatabaseSync(":memory:");
  sql.exec(schema.content);
  const db = {
    all: (q, v) => sql.prepare(q).all(...v),
    run: (q, v) => sql.prepare(q).run(...v).changes
  };
  const student = {role: "student", owner: "s1", classes: [{id: "c1", name: "سوم الف"}]};
  const now = Date.now();
  const day = 86_400_000;

  // ثبت فعالیت در امروز، ۲ روز قبل و ۳ روز قبل (دیروز روز استراحت بوده -> استریک نباید بشکند!)
  sql.prepare("INSERT INTO studio_learning_sessions VALUES(?,?,?,?,?,?,?)").run("s-today", "c1", "s1", null, "practice", 600, now);
  sql.prepare("INSERT INTO studio_learning_sessions VALUES(?,?,?,?,?,?,?)").run("s-2d", "c1", "s1", null, "lesson", 900, now - 2 * day);
  sql.prepare("INSERT INTO studio_learning_sessions VALUES(?,?,?,?,?,?,?)").run("s-3d", "c1", "s1", null, "homework", 600, now - 3 * day);

  const stats = await analytics.getStudentLearningStats(db, student, {days: 7, now});
  assert.equal(stats.totalMinutes, 35);
  assert.equal(stats.goalMet, true); // پیش‌فرض هدف هفتگی ۳۰ دقیقه
  assert.equal(stats.currentStreakDays, 3);
  assert.equal(stats.graceDayProtected, true);
  assert.equal(stats.dailyMinutes.length, 7);

  // رد زمان بالای ۱ ساعت (3600 ثانیه) و رد کلاس غیرمجاز
  await assert.rejects(analytics.recordLearningTime(db, student, {classId: "c1", activity: "lesson", durationSec: 4000}), {status: 400});
  await assert.rejects(analytics.recordLearningTime(db, student, {classId: "c99", activity: "lesson", durationSec: 120}), {status: 403});
  sql.close();
});

test("آزمون سرتاسری HTTP: ثبت زمان یادگیری یکتا، هدف هفتگی، نمای ۷ روزه کلاس، داشبورد تحلیلی مدیر و گفت‌وگو", async t => {
  const probe = http.createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "slvr-analytics-"));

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
  const pass = "Analytics#2026!";
  for (const [username, name, role] of [
    ["teacher1", "معلم اول", "teacher"],
    ["teacher2", "معلم دوم", "teacher"],
    ["student1", "سارا", "student"],
    ["student2", "آرش", "student"],
    ["student3", "کیان", "student"],
    ["parent1", "مادر سارا", "parent"],
    ["parent2", "والد دیگر", "parent"]
  ]) assert.equal((await api("/api/school/create-user", {username, name, role, password: pass}, adminCookie)).status, 200);

  const users = (await api("/api/school/dashboard", undefined, adminCookie)).data.users;
  const idOf = u => users.find(x => x.username === u).id;
  await api("/api/school/create-class", {name: "سوم الف", teacher: idOf("teacher1")}, adminCookie);
  await api("/api/school/create-class", {name: "سوم ب", teacher: idOf("teacher2")}, adminCookie);
  const classes = (await api("/api/school/dashboard", undefined, adminCookie)).data.classes;
  const c1 = classes.find(c => c.teacher_id === idOf("teacher1")).id;
  const c2 = classes.find(c => c.teacher_id === idOf("teacher2")).id;

  // سارا و آرش در کلاس ۱؛ کیان در کلاس ۲ (بدون فعالیت -> هشدار no-weekly-activity)
  await api("/api/school/enroll", {classId: c1, student: idOf("student1")}, adminCookie);
  await api("/api/school/enroll", {classId: c1, student: idOf("student2")}, adminCookie);
  await api("/api/school/enroll", {classId: c2, student: idOf("student3")}, adminCookie);
  await api("/api/school/link-parent", {parent: idOf("parent1"), student: idOf("student1")}, adminCookie);

  const t1Cookie = (await api("/api/school/login", {username: "teacher1", password: pass})).cookie;
  const t2Cookie = (await api("/api/school/login", {username: "teacher2", password: pass})).cookie;
  const s1Cookie = (await api("/api/school/login", {username: "student1", password: pass})).cookie;
  const p1Cookie = (await api("/api/school/login", {username: "parent1", password: pass})).cookie;
  const p2Cookie = (await api("/api/school/login", {username: "parent2", password: pass})).cookie;

  // انتشار درس در کلاس ۱ و پاسخ درست سارا
  await api("/api/school/studio", {action: "save", kind: "question", id: "q1", rev: 0, content: {prompt: "۲+۳؟", answer: "۵"}}, t1Cookie);
  await api("/api/school/studio", {action: "save", kind: "lesson", id: "l1", rev: 0, content: {title: "جمع", goal: "جمع", body: "بشمار.", questions: ["q1"], modes: ["practice"]}}, t1Cookie);
  const prev = await api("/api/school/studio", {action: "preview", id: "l1", classId: c1}, t1Cookie);
  await api("/api/school/studio", {action: "publish", id: "l1", classId: c1, approved: true, signature: prev.data.signature}, t1Cookie);
  await api("/api/school/studio", {action: "answer", release: 1, mode: "practice", idx: 0, answer: "۵"}, s1Cookie);

  // ۱. ثبت زمان مطالعه با یکتایی sessionId
  const tLog1 = await api("/api/school/analytics/time", {classId: c1, activity: "practice", durationSec: 1200, sessionId: "sess-1"}, s1Cookie);
  assert.equal(tLog1.status, 201);
  assert.equal(tLog1.data.recorded, true);
  assert.equal(tLog1.data.weekMinutes, 20);

  // تکرار همان sessionId نباید زمان را دوباره اضافه کند
  const tLogDup = await api("/api/school/analytics/time", {classId: c1, activity: "practice", durationSec: 1200, sessionId: "sess-1"}, s1Cookie);
  assert.equal(tLogDup.status, 200);
  assert.equal(tLogDup.data.deduplicated, true);
  assert.equal(tLogDup.data.weekMinutes, 20);

  // تنظیم هدف هفتگی توسط دانش‌آموز (۲۰ دقیقه -> goalMet = true)
  const goalRes = await api("/api/school/analytics/goal", {targetMinutes: 20}, s1Cookie);
  assert.equal(goalRes.status, 200);
  assert.equal(goalRes.data.targetMinutes, 20);
  assert.equal((await api("/api/school/analytics/goal", {learner: idOf("student1"), targetMinutes: 40}, t2Cookie)).status, 403);

  // ۲. آمار مطالعه دانش‌آموز (دسترسی دقیق نقش‌ها)
  const s1Stats = await api("/api/school/analytics/student?days=7", undefined, s1Cookie);
  assert.equal(s1Stats.status, 200);
  assert.equal(s1Stats.data.totalMinutes, 20);
  assert.equal(s1Stats.data.goalMet, true);

  const p1Stats = await api("/api/school/analytics/student?days=7", undefined, p1Cookie);
  assert.equal(p1Stats.status, 200);
  assert.equal(p1Stats.data.totalMinutes, 20);
  assert.equal((await api("/api/school/analytics/student?learner=" + idOf("student1"), undefined, p2Cookie)).status, 403);

  // ۳. نمای ۷ روزه کلاس (Class Snapshot)
  assert.equal((await api("/api/school/analytics/class-snapshot?classId=" + c1, undefined, s1Cookie)).status, 403);
  assert.equal((await api("/api/school/analytics/class-snapshot?classId=" + c1, undefined, t2Cookie)).status, 403);
  const snap = await api("/api/school/analytics/class-snapshot?classId=" + c1 + "&days=7", undefined, t1Cookie);
  assert.equal(snap.status, 200);
  assert.equal(snap.data.overview.totalLearners, 2);
  assert.equal(snap.data.overview.activeLearners, 1);
  assert.equal(snap.data.overview.totalMinutes, 20);
  assert.equal(snap.data.overview.masteryAveragePercent, 100);
  assert.equal(snap.data.celebrations.length, 1);
  assert.equal(snap.data.needsIntervention.length, 1); // آرش هنوز فعالیتی نداشته
  assert.equal(snap.data.dailyTrend.length, 7);

  // ثبت یک ارجاع ایمنی کودک برای آزمایش هشدار critical مدیر
  await api("/api/school/agent-tools", {tool: "escalate_to_human", args: {category: "child-safety", classId: String(c1)}}, s1Cookie);

  // ۴. داشبورد تحلیلی مدیر در سطح کل مدرسه (فقط admin)
  assert.equal((await api("/api/school/analytics/school", undefined, t1Cookie)).status, 403);
  assert.equal((await api("/api/school/analytics/school", undefined, s1Cookie)).status, 403);
  const schoolDash = await api("/api/school/analytics/school?days=7", undefined, adminCookie);
  assert.equal(schoolDash.status, 200);
  assert.equal(schoolDash.data.schoolOverview.totalClasses, 2);
  assert.equal(schoolDash.data.schoolOverview.weeklyActiveStudents, 1);
  assert.equal(schoolDash.data.schoolOverview.totalLearningMinutes, 20);
  assert.equal(schoolDash.data.schoolOverview.childSafetyOpen, 1);
  assert.equal(schoolDash.data.classes.length, 2);
  assert.ok(schoolDash.data.alerts.some(a => a.code === "child-safety-open" && a.severity === "critical"));
  assert.ok(schoolDash.data.alerts.some(a => a.code === "no-weekly-activity" && a.classId === c2));

  // ۵. اجرای گفت‌وگویی بدون تماس با مدل بیرونی
  const tConv = await api("/api/tutor/conversation", {text: "نمای ۷ روزه کلاس را بده"}, t1Cookie);
  assert.equal(tConv.status, 200);
  assert.equal(tConv.data.toolResult.tool, "get_class_snapshot");

  const sConv = await api("/api/tutor/conversation", {text: "زمان مطالعه من چقدره؟"}, s1Cookie);
  assert.equal(sConv.status, 200);
  assert.equal(sConv.data.toolResult.tool, "get_learning_stats");
  assert.ok(sConv.data.reply.text.includes("20 دقیقه"));
});
