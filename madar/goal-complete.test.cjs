"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const http = require("node:http");
const {createHmac} = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {spawn} = require("node:child_process");
const {validateWebhookUrl} = require("./notifications.cjs");

test("محافظ SSRF برای نشانی وب‌هوک ایمنی کودک", () => {
  assert.equal(validateWebhookUrl("https://alerts.school.ir/hook"),"https://alerts.school.ir/hook");
  assert.equal(validateWebhookUrl("http://127.0.0.1:4555/hook"),"http://127.0.0.1:4555/hook");
  assert.equal(validateWebhookUrl("http://alerts.school.ir/hook"),null);
  assert.equal(validateWebhookUrl("https://169.254.169.254/latest/meta-data"),null);
  assert.equal(validateWebhookUrl("https://10.0.0.5/internal"),null);
  assert.equal(validateWebhookUrl("https://192.168.1.10/hook"),null);
  assert.equal(validateWebhookUrl("https://user:pass@alerts.school.ir/hook"),null);
});

test("آزمون سرتاسری /goal: سلامت سیستم، دعوت گروهی، فهرست کلاس، حذف عضو، وب‌هوک امضاشده ایمنی، ممیزی مدیر و گفت‌وگوی کارتابل/تسلط", async t => {
  const webhookSecret = "webhook-hmac-secret-2026";
  let webhookReceived = null;
  let webhookSig = null;
  let webhookRawBody = "";
  const webhookDone = new Promise(resolve => {
    const hookServer = http.createServer(async (req,res) => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      webhookRawBody = raw;
      webhookSig = req.headers["x-madar-signature"];
      webhookReceived = JSON.parse(raw);
      res.writeHead(200);
      res.end("ok");
      resolve();
    });
    hookServer.listen(0,"127.0.0.1");
    t.after(() => hookServer.close());
    t._hookServer = hookServer;
  });
  await once(t._hookServer,"listening");
  const hookUrl = "http://127.0.0.1:" + t._hookServer.address().port + "/safety";

  const probe = http.createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(),"slvr-goal-"));

  const child = spawn(process.execPath,[path.join(__dirname,"server.cjs")],{
    env:{
      ...process.env,
      MADAR_PORT:String(port),
      MADAR_DATA_DIR:dataDir,
      MADAR_SAFETY_WEBHOOK_URL:hookUrl,
      MADAR_SAFETY_WEBHOOK_SECRET:webhookSecret,
      CODESPACES:"false"
    },
    stdio:["ignore","pipe","inherit"]
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child,"exit");
      child.kill();
      await closed;
    }
    await fs.rm(dataDir,{recursive:true,force:true});
  });
  await Promise.race([once(child.stdout,"data"),once(child,"exit").then(() => { throw new Error("Server exited"); })]);

  const adminPass = (await fs.readFile(path.join(dataDir,"admin-first-login.txt"),"utf8")).split(/\r?\n/)[1];
  async function api(route,body,cookie) {
    const headers = {Origin:origin};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(origin + route,{
      method:body === undefined ? "GET" : "POST",
      headers,
      body:body === undefined ? undefined : JSON.stringify(body)
    });
    return {status:res.status,data:await res.json(),cookie:res.headers.get("set-cookie")?.split(";")[0] || null};
  }

  // ۱. نقطهٔ پایانی سلامت سرویس
  const health = await api("/api/health");
  assert.equal(health.status,200);
  assert.equal(health.data.ok,true);
  assert.equal(health.data.db,"ok");
  assert.equal(health.data.mode,"school-server");

  // ساخت معلم و کلاس
  const adminCookie = (await api("/api/school/login",{username:"admin",password:adminPass})).cookie;
  const pass = "GoalPass#2026!";
  await api("/api/school/create-user",{username:"teacher1",name:"معلم اول",role:"teacher",password:pass},adminCookie);
  const users = (await api("/api/school/dashboard",undefined,adminCookie)).data.users;
  const t1Id = users.find(u => u.username === "teacher1").id;
  await api("/api/school/create-class",{name:"سوم الف",teacher:t1Id},adminCookie);
  const classId = (await api("/api/school/dashboard",undefined,adminCookie)).data.classes[0].id;
  const tCookie = (await api("/api/school/login",{username:"teacher1",password:pass})).cookie;

  // ۲. صدور دعوت گروهی (۳ کد) و رد تعداد بالای ۳۰
  assert.equal((await api("/api/school/bulk-invites",{classId,count:31},tCookie)).status,400);
  const bulk = await api("/api/school/bulk-invites",{classId,count:3},tCookie);
  assert.equal(bulk.status,201);
  assert.equal(bulk.data.invites.length,3);

  // ثبت‌نام دانش‌آموز با یکی از کدهای دعوت گروهی
  const sReg = await api("/api/school/register",{
    inviteCode:bulk.data.invites[0].inviteCode,name:"سارا",username:"sara_bulk",password:pass
  });
  assert.equal(sReg.status,201);
  const sCookie = sReg.cookie;
  const sId = (await api("/api/school/dashboard",undefined,sCookie)).data.user.id;

  // ۳. فهرست کلاس (class-roster): ۱ دانش‌آموز و ۲ دعوت باز؛ دانش‌آموز 403 می‌گیرد
  assert.equal((await api("/api/school/class-roster?classId=" + classId,undefined,sCookie)).status,403);
  const roster = await api("/api/school/class-roster?classId=" + classId,undefined,tCookie);
  assert.equal(roster.status,200);
  assert.equal(roster.data.students.length,1);
  assert.equal(roster.data.pendingInvites,2);

  // ۴. ارسال پیام ایمنی کودک در گفت‌وگو -> ثبت ارجاع + ارسال وب‌هوک امضاشده و ناشناس
  const safetyRes = await api("/api/tutor/conversation",{text:"احساس امنیت نمی‌کنم، کسی اذیتم می‌کند"},sCookie);
  assert.equal(safetyRes.status,200);
  assert.equal(safetyRes.data.source,"adult-support");
  assert.ok(safetyRes.data.escalationId);

  await webhookDone;
  assert.equal(webhookReceived.event,"child-safety-escalation");
  assert.equal(webhookReceived.escalationId,safetyRes.data.escalationId);
  assert.equal(webhookReceived.category,"child-safety");
  assert.ok(!webhookRawBody.includes("سارا"));
  assert.ok(!webhookRawBody.includes("اذیتم"));
  const expectedSig = "sha256=" + createHmac("sha256",webhookSecret).update(webhookRawBody).digest("hex");
  assert.equal(webhookSig,expectedSig);

  // ۵. گفت‌وگوی کارتابل معلم و سطح تسلط دانش‌آموز
  const tQueue = await api("/api/tutor/conversation",{text:"کارتابل امروز معلم چیه؟"},tCookie);
  assert.equal(tQueue.status,200);
  assert.equal(tQueue.data.toolResult.tool,"get_teacher_action_queue");
  assert.equal(tQueue.data.toolResult.data.summary.childSafetyCount,1);

  const sMastery = await api("/api/tutor/conversation",{text:"سطح تسلط من چطوره؟"},sCookie);
  assert.equal(sMastery.status,200);
  assert.equal(sMastery.data.toolResult.tool,"get_student_mastery_profile");

  // ۶. حذف دانش‌آموز از عضویت کلاس (remove-student)
  const rem = await api("/api/school/remove-student",{classId,studentId:sId},tCookie);
  assert.equal(rem.status,200);
  assert.equal(rem.data.removed,true);
  const rosterAfter = await api("/api/school/class-roster?classId=" + classId,undefined,tCookie);
  assert.equal(rosterAfter.data.students.length,0);

  // ۷. مسیر ممیزی مدیر (/api/school/audit): فقط admin، بدون افشای رمز یا کد دعوت
  assert.equal((await api("/api/school/audit",undefined,tCookie)).status,403);
  const auditRes = await api("/api/school/audit?limit=50",undefined,adminCookie);
  assert.equal(auditRes.status,200);
  const events = auditRes.data.entries.map(e => e.event);
  assert.ok(events.includes("bulk-invites"));
  assert.ok(events.includes("child-safety-escalation"));
  assert.ok(events.includes("remove-student"));
  assert.ok(!JSON.stringify(auditRes.data).includes(bulk.data.invites[0].inviteCode));
});
