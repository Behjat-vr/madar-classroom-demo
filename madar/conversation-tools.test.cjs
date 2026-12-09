"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {spawn} = require("node:child_process");

test("اجرای مستقیم ابزارهای استاد رضایی در مسیر گفت‌وگوی /api/tutor/conversation (آفلاین، ابهام، فرمان مدل و ارجاع)", async t => {
  let upstreamReply = "@prepare_pack 2 1";
  let upstreamCalls = 0;
  const upstream = http.createServer(async (req,res) => {
    upstreamCalls++;
    for await (const _ of req) { void _; }
    res.setHeader("Content-Type","application/json");
    res.end(JSON.stringify({choices:[{message:{content:upstreamReply}}]}));
  });
  upstream.listen(0,"127.0.0.1");
  await once(upstream,"listening");
  t.after(() => upstream.close());

  const probe = http.createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(),"slvr-conv-tools-"));

  const child = spawn(process.execPath,[path.join(__dirname,"server.cjs")],{
    env:{
      ...process.env,
      MADAR_PORT:String(port),
      MADAR_DATA_DIR:dataDir,
      OPENAI_MODEL:"test-model",
      OPENAI_BASE_URL:"http://127.0.0.1:" + upstream.address().port,
      OPENAI_API_KEY:"test-key",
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

  const adminCookie = (await api("/api/school/login",{username:"admin",password:adminPass})).cookie;
  const pass = "ConvPass#2026!";
  for (const [username,name,role] of [
    ["teacher1","معلم ریاضی","teacher"],
    ["student1","سارا","student"],
    ["parent1","مادر سارا","parent"]
  ]) assert.equal((await api("/api/school/create-user",{username,name,role,password:pass},adminCookie)).status,200);

  const users = (await api("/api/school/dashboard",undefined,adminCookie)).data.users;
  const idOf = u => users.find(x => x.username === u).id;
  await api("/api/school/create-class",{name:"سوم الف",teacher:idOf("teacher1")},adminCookie);
  const classId = (await api("/api/school/dashboard",undefined,adminCookie)).data.classes[0].id;
  await api("/api/school/enroll",{classId,student:idOf("student1")},adminCookie);
  await api("/api/school/link-parent",{parent:idOf("parent1"),student:idOf("student1")},adminCookie);

  const tCookie = (await api("/api/school/login",{username:"teacher1",password:pass})).cookie;
  const sCookie = (await api("/api/school/login",{username:"student1",password:pass})).cookie;
  const pCookie = (await api("/api/school/login",{username:"parent1",password:pass})).cookie;

  // انتشار درس اول با ۳ سؤال تأییدشده
  await api("/api/school/studio",{action:"save",kind:"question",id:"q1",rev:0,content:{prompt:"۲+۳؟",answer:"۵"}},tCookie);
  await api("/api/school/studio",{action:"save",kind:"question",id:"q2",rev:0,content:{prompt:"۱+۴؟",answer:"۵"}},tCookie);
  await api("/api/school/studio",{action:"save",kind:"question",id:"q3",rev:0,content:{prompt:"۳+۴؟",answer:"۷"}},tCookie);
  await api("/api/school/studio",{action:"save",kind:"lesson",id:"l1",rev:0,content:{
    title:"جمع",goal:"جمع ساده",body:"دو دسته را بشمار.",questions:["q1","q2","q3"],modes:["practice","both","homework"]
  }},tCookie);
  const prev1 = await api("/api/school/studio",{action:"preview",id:"l1",classId},tCookie);
  await api("/api/school/studio",{action:"publish",id:"l1",classId,approved:true,signature:prev1.data.signature},tCookie);

  // ۱. اجرای قطعی و بدون مصرف مدل در گفت‌وگوی معلم
  const chatDraft = await api("/api/tutor/conversation",{
    text:"برای همین درس، از سؤال‌های تأییدشده‌اش دو تمرین و یک تکلیف آماده کن."
  },tCookie);
  assert.equal(chatDraft.status,200);
  assert.equal(chatDraft.data.source,"agent-tool");
  assert.equal(chatDraft.data.toolResult.ok,true);
  assert.equal(chatDraft.data.toolResult.data.counts.practice,2);
  assert.equal(chatDraft.data.toolResult.data.counts.homework,1);
  assert.equal(upstreamCalls,0);

  // ۲. اجرای فرمان @prepare_pack صادرشده توسط مدل برای معلم
  const modelTriggered = await api("/api/tutor/conversation",{
    text:"یک بسته برای تمرین بچه‌ها می‌خواهم"
  },tCookie);
  assert.equal(modelTriggered.status,200);
  assert.equal(modelTriggered.data.source,"agent-tool");
  assert.equal(modelTriggered.data.toolResult.ok,true);
  assert.equal(modelTriggered.data.toolResult.data.deduplicated,true);
  assert.equal(upstreamCalls,1);

  // ۳. وقتی دو درس منتشر شده باشند، گفت‌وگو خطای ساختاری ابهام درس برمی‌گرداند
  await api("/api/school/studio",{action:"save",kind:"lesson",id:"l2",rev:0,content:{
    title:"کسرها",goal:"شناخت کسر",body:"قسمت‌های مساوی",questions:["q1"],modes:["practice"]
  }},tCookie);
  const prev2 = await api("/api/school/studio",{action:"preview",id:"l2",classId},tCookie);
  await api("/api/school/studio",{action:"publish",id:"l2",classId,approved:true,signature:prev2.data.signature},tCookie);

  const ambig = await api("/api/tutor/conversation",{
    text:"برای همین درس، از سؤال‌های تأییدشده‌اش دو تمرین و یک تکلیف آماده کن."
  },tCookie);
  assert.equal(ambig.status,200);
  assert.equal(ambig.data.source,"agent-tool");
  assert.equal(ambig.data.toolResult.ok,false);
  assert.equal(ambig.data.toolResult.error,"ambiguous-lesson");
  assert.equal(ambig.data.toolResult.candidates.length,2);

  // ۴. پرسش والد برای گزارش پیشرفت فرزندش در گفت‌وگو
  const pChat = await api("/api/tutor/conversation",{text:"گزارش پیشرفت فرزندم چطوره؟"},pCookie);
  assert.equal(pChat.status,200);
  assert.equal(pChat.data.source,"agent-tool");
  assert.equal(pChat.data.toolResult.tool,"get_progress_report");
  assert.equal(pChat.data.toolResult.ok,true);

  // ۵. نگرانی حفاظت کودک دانش‌آموز در گفت‌وگو -> پاسخ حمایتی + ثبت خودکار escalationId بدون متن خصوصی
  const distress = await api("/api/tutor/conversation",{text:"احساس امنیت نمی‌کنم"},sCookie);
  assert.equal(distress.status,200);
  assert.equal(distress.data.source,"adult-support");
  assert.ok(distress.data.escalationId);
});
