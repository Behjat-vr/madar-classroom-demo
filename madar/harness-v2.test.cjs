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
const {studio} = require("./lesson-studio.cjs");
const {
  toOpenAITools,
  dispatchTool,
  proposeToolAction,
  confirmToolAction,
  buildLearnerMemoryPrompt,
  getToolTelemetry
} = require("./agent-tools.cjs");
const {createCircuitBreaker, generateWithRepair, runAgentLoop} = require("./harness-runtime.cjs");
const schema = require("./studio-schema.cjs");

function memoryDb() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(schema.content);
  return {
    sql,
    db:{
      all:(q,v) => sql.prepare(q).all(...v),
      run:(q,v) => sql.prepare(q).run(...v).changes
    }
  };
}

test("هارنس نسخه ۲ (واحد): JSON Schema، حلقهٔ چندگامه، تأیید انسان، حافظهٔ آموزشی، تله‌متری، خودترمیمی و مدار قطع‌کن", async () => {
  const {sql,db} = memoryDb();
  const teacher = {role:"teacher",owner:"t1",classes:[{id:"c1",name:"سوم الف"}]};
  const otherTeacher = {role:"teacher",owner:"t2",classes:[{id:"c2",name:"سوم ب"}]};
  const student = {role:"student",owner:"s1",name:"سارا",classes:[{id:"c1",name:"سوم الف"}]};

  // ۱. خروجی استاندارد OpenAI Function Calling JSON Schema
  const tSchemas = toOpenAITools("teacher");
  assert.ok(tSchemas.length >= 15);
  const packSchema = tSchemas.find(t => t.function.name === "prepare_lesson_pack");
  assert.equal(packSchema.type,"function");
  assert.equal(packSchema.function.parameters.type,"object");
  assert.equal(packSchema.function.parameters.additionalProperties,false);
  assert.ok(packSchema.function.parameters.properties.practiceCount.type === "integer");

  // ساخت و انتشار درس تأییدشده
  await studio(db,teacher,{action:"save",kind:"question",id:"q1",rev:0,content:{prompt:"۲+۳؟",answer:"۵"}});
  await studio(db,teacher,{action:"save",kind:"question",id:"q2",rev:0,content:{prompt:"۳+۴؟",answer:"۷"}});
  await studio(db,teacher,{action:"save",kind:"lesson",id:"l1",rev:0,content:{
    title:"جمع مهره‌ها",goal:"جمع",body:"بشمار.",questions:["q1","q2"],modes:["practice","homework"]
  }});
  const prev = await studio(db,teacher,{action:"preview",id:"l1",classId:"c1"});
  await studio(db,teacher,{action:"publish",id:"l1",classId:"c1",approved:true,signature:prev.signature});

  // ۲. حلقهٔ چندگامه (diagnose_class_misconceptions -> prepare_lesson_pack -> پاسخ نهایی)
  let turn = 0;
  const loopRes = await runAgentLoop({
    db,actor:teacher,
    messages:[{role:"user",content:"ببین کلاس چطوره و یک تمرین و یک تکلیف آماده کن"}],
    callModel:async () => {
      turn++;
      if (turn === 1) return {tool_calls:[{id:"c1",function:{name:"diagnose_class_misconceptions",arguments:JSON.stringify({classId:"c1"})}}]};
      if (turn === 2) return {tool_calls:[{id:"c2",function:{name:"prepare_lesson_pack",arguments:JSON.stringify({release:1,practiceCount:1,homeworkCount:1})}}]};
      return {content:"تحلیل انجام شد و بستهٔ پیش‌نویس آماده است."};
    }
  });
  assert.equal(loopRes.status,"completed");
  assert.equal(loopRes.steps.length,2);
  assert.equal(loopRes.steps[0].tool,"diagnose_class_misconceptions");
  assert.equal(loopRes.steps[1].tool,"prepare_lesson_pack");

  // ۳. تأیید دو-مرحله‌ای انسان (Human-in-the-Loop) وقتی مدل ابزار حساس share_family_guidance را پیشنهاد می‌دهد
  const sensitiveLoop = await runAgentLoop({
    db,actor:teacher,
    messages:[{role:"user",content:"برای والد سارا توصیهٔ خانگی بفرست"}],
    callModel:async () => ({
      tool_calls:[{id:"c3",function:{name:"share_family_guidance",arguments:JSON.stringify({classId:"c1",learner:"s1",topic:"جمع",activity:"با ۵ مهره تمرین کنید."})}}]
    })
  });
  assert.equal(sensitiveLoop.status,"confirmation_required");
  const token = sensitiveLoop.pendingAction.confirmToken;
  assert.ok(token.startsWith("cfm-"));

  // معلم دیگر نمی‌تواند توکن را تأیید کند (403)
  await assert.rejects(confirmToolAction(db,otherTeacher,token),{status:403});
  // تأیید توسط خود معلم اجرا می‌شود و تکرارش 409 می‌دهد
  const confirmed = await confirmToolAction(db,teacher,token);
  assert.equal(confirmed.confirmed,true);
  assert.equal(confirmed.result.kind,"family-tip");
  await assert.rejects(confirmToolAction(db,teacher,token),{status:409,message:"already-confirmed"});

  // توکن منقضی‌شده -> 410 expired
  const expProp = await proposeToolAction(db,teacher,"share_family_guidance",{classId:"c1",learner:"s1",topic:"جمع",activity:"تست"});
  sql.prepare("UPDATE studio_pending_actions SET expires_at=? WHERE token=?").run(Date.now() - 1000,expProp.confirmToken);
  await assert.rejects(confirmToolAction(db,teacher,expProp.confirmToken),{status:410,message:"expired"});

  // ۴. حافظهٔ آموزشی ساختاریافتهٔ دانش‌آموز (Zero-LLM، بدون PII)
  await dispatchTool(db,student,"submit_student_answer",{release:1,mode:"practice",idx:0,answer:"۴"});
  await dispatchTool(db,student,"scaffold_student_step",{release:1,mode:"practice",idx:0,rung:1});
  await dispatchTool(db,student,"set_learning_habit_or_break",{mood:"curious"});
  const mem = await buildLearnerMemoryPrompt(db,student,["کسرها","با شکل و مهره بهتر یاد می‌گیرم"]);
  assert.ok(mem.includes("تسلط اخیر"));
  assert.ok(mem.includes("جمع مهره‌ها"));
  assert.ok(mem.includes("کنجکاو"));
  assert.ok(mem.includes("شکل و مهره"));

  // ۵. تله‌متری ناشناس ابزارها
  const tel = await getToolTelemetry(db);
  assert.ok(tel.totalCalls >= 5);
  assert.ok(tel.byTool.some(t => t.tool === "prepare_lesson_pack"));

  // ۶. خودترمیمی خروجی (Self-Repair) و مدار قطع‌کن (Circuit Breaker)
  let repairAttempt = 0;
  const repaired = await generateWithRepair({
    callModel:async () => (++repairAttempt === 1 ? "جواب ۵ است" : "دو دسته را کنار هم بگذار و بشمار."),
    validate:raw => raw.includes("۵") ? {ok:false,reason:"spoiler"} : {ok:true,value:raw},
    fallback:"متن امن"
  });
  assert.equal(repaired.source,"self-repaired");
  assert.equal(repaired.repaired,true);

  let fakeNow = 1_000_000;
  const breaker = createCircuitBreaker({failureThreshold:3,cooldownMs:30_000});
  for (let i = 0; i < 3; i++) breaker.recordFailure(fakeNow);
  assert.equal(breaker.status(fakeNow).state,"open");
  let modelHitWhileOpen = false;
  const shortCircuited = await generateWithRepair({
    callModel:async () => { modelHitWhileOpen = true; return "ok"; },
    validate:raw => ({ok:true,value:raw}),
    fallback:"فالبک فوری",
    breaker,
    now:() => fakeNow
  });
  assert.equal(modelHitWhileOpen,false);
  assert.equal(shortCircuited.source,"circuit-breaker-fallback");
  assert.equal(breaker.canAttempt(fakeNow + 31_000),true);
  sql.close();
});

test("هارنس نسخه ۲ (HTTP): قالب OpenAI، تله‌متری و تزریق حافظهٔ دانش‌آموز در گفت‌وگو", async t => {
  let lastSystemPrompt = "";
  const upstream = http.createServer(async (req,res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const parsed = JSON.parse(raw);
    lastSystemPrompt = parsed.messages?.[0]?.content || "";
    res.setHeader("Content-Type","application/json");
    res.end(JSON.stringify({choices:[{message:{content:"بیا با مهره‌ها قدم‌به‌قدم تمرین کنیم."}}]}));
  });
  upstream.listen(0,"127.0.0.1");
  await once(upstream,"listening");
  t.after(() => upstream.close());

  const probe = http.createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(),"slvr-harness-v2-"));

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
  const pass = "HarnessV2#2026!";
  for (const [username,name,role] of [
    ["teacher1","معلم اول","teacher"],
    ["student1","سارا","student"]
  ]) await api("/api/school/create-user",{username,name,role,password:pass},adminCookie);
  const users = (await api("/api/school/dashboard",undefined,adminCookie)).data.users;
  const idOf = u => users.find(x => x.username === u).id;
  await api("/api/school/create-class",{name:"سوم الف",teacher:idOf("teacher1")},adminCookie);
  const classId = (await api("/api/school/dashboard",undefined,adminCookie)).data.classes[0].id;
  await api("/api/school/enroll",{classId,student:idOf("student1")},adminCookie);

  const tCookie = (await api("/api/school/login",{username:"teacher1",password:pass})).cookie;
  const sCookie = (await api("/api/school/login",{username:"student1",password:pass})).cookie;

  // ۱. دریافت ابزارها در قالب استاندارد OpenAI JSON Schema
  const openAIToolsRes = await api("/api/school/agent-tools?format=openai",undefined,tCookie);
  assert.equal(openAIToolsRes.status,200);
  assert.equal(openAIToolsRes.data.tools[0].type,"function");

  // ۲. ثبت ترجیح یادگیری و یک حال‌واحوال دانش‌آموز -> تزریق خودکار در System Prompt گفت‌وگو
  await api("/api/school/intake-save",{revision:0,answers:["جمع کسرها","با تصویر و مهره"]},sCookie);
  await api("/api/school/agent-tools",{tool:"set_learning_habit_or_break",args:{mood:"curious"}},sCookie);
  const chatRes = await api("/api/tutor/conversation",{text:"چطور جمع کنم؟"},sCookie);
  assert.equal(chatRes.status,200);
  assert.ok(lastSystemPrompt.includes("حافظهٔ آموزشی معتبر دانش‌آموز"));
  assert.ok(lastSystemPrompt.includes("با تصویر و مهره"));

  // ۳. مسیر تله‌متری: برای معلم 200 و برای دانش‌آموز 403
  assert.equal((await api("/api/school/telemetry",undefined,sCookie)).status,403);
  const telRes = await api("/api/school/telemetry",undefined,tCookie);
  assert.equal(telRes.status,200);
  assert.ok(telRes.data.totalCalls >= 1);
});
