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
const {dispatchTool,listToolsForRole} = require("./agent-tools.cjs");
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

test("ابزارهای آموزشی و تربیتی معلم واقعی: داربست، تشخیص بدفهمی، مرور فاصله‌دار، تشویق، وقفه، راهنمای خانواده و دفترچه تربیتی", async () => {
  const {sql,db} = memoryDb();
  const teacher = {role:"teacher",owner:"t1",classes:[{id:"c1",name:"سوم الف"}]};
  const student = {role:"student",owner:"s1",name:"سارا",classes:[{id:"c1",name:"سوم الف"}]};
  const parent = {role:"parent",owner:"p1",children:["s1"],classes:[]};
  const otherParent = {role:"parent",owner:"p2",children:["s2"],classes:[]};

  // تفکیک نقش برای ابزارهای جدید
  const teacherToolNames = listToolsForRole("teacher").map(t => t.name);
  const studentToolNames = listToolsForRole("student").map(t => t.name);
  const parentToolNames = listToolsForRole("parent").map(t => t.name);
  assert.ok(teacherToolNames.includes("diagnose_class_misconceptions"));
  assert.ok(teacherToolNames.includes("record_pedagogical_praise"));
  assert.ok(teacherToolNames.includes("share_family_guidance"));
  assert.ok(studentToolNames.includes("scaffold_student_step"));
  assert.ok(studentToolNames.includes("plan_spaced_review"));
  assert.ok(studentToolNames.includes("set_learning_habit_or_break"));
  assert.ok(!studentToolNames.includes("share_family_guidance"));
  assert.ok(!studentToolNames.includes("diagnose_class_misconceptions"));
  assert.ok(parentToolNames.includes("get_pedagogical_journal"));
  assert.ok(!parentToolNames.includes("scaffold_student_step"));

  // ساخت و انتشار درس تأییدشده
  await studio(db,teacher,{action:"save",kind:"question",id:"q1",rev:0,content:{prompt:"دو به اضافهٔ سه چند است؟",answer:"۵"}});
  await studio(db,teacher,{action:"save",kind:"question",id:"q2",rev:0,content:{prompt:"سه مهره و چهار مهره چند مهره می‌شود؟",answer:"۷"}});
  await studio(db,teacher,{action:"save",kind:"lesson",id:"l1",rev:0,content:{
    title:"جمع مهره‌ها",goal:"جمع دو دسته",body:"دو دسته مهره را کنار هم بگذار و یکی‌یکی بشمار.",
    questions:["q1","q2"],modes:["practice","homework"]
  }});
  const prev = await studio(db,teacher,{action:"preview",id:"l1",classId:"c1"});
  await studio(db,teacher,{action:"publish",id:"l1",classId:"c1",approved:true,signature:prev.signature});

  // ۱. داربست گام‌به‌گام (پله ۱ تا ۳، محافظ لو نرفتن جواب، کش شدن پله تکراری)
  const rung1 = await dispatchTool(db,student,"scaffold_student_step",{release:1,mode:"practice",idx:0,rung:1});
  assert.equal(rung1.rung,1);
  assert.equal(rung1.source,"scaffold-ladder");
  assert.equal(rung1.suggestAdultHelp,false);

  const rung1Cached = await dispatchTool(db,student,"scaffold_student_step",{release:1,mode:"practice",idx:0,rung:1});
  assert.equal(rung1Cached.source,"cached-scaffold");
  assert.equal(rung1Cached.hint,rung1.hint);

  const rung2Guarded = await dispatchTool(db,student,"scaffold_student_step",{release:1,mode:"practice",idx:0,rung:2},async () => ({
    text:"جواب این سؤال ۵ است."
  }));
  assert.equal(rung2Guarded.source,"safety-guard");
  assert.ok(!rung2Guarded.hint.includes("جواب این سؤال ۵"));

  const rung3 = await dispatchTool(db,student,"scaffold_student_step",{release:1,mode:"practice",idx:0,rung:3});
  assert.equal(rung3.rung,3);
  assert.equal(rung3.suggestAdultHelp,true);

  // دانش‌آموز روی سؤال ۱ دو بار غلط (با تلاش دوباره) و روی سؤال ۲ یک بار غلط می‌زند
  await dispatchTool(db,student,"submit_student_answer",{release:1,mode:"practice",idx:0,answer:"۴"});
  await dispatchTool(db,student,"submit_student_answer",{release:1,mode:"practice",idx:0,answer:"۶",retry:true,afterAttempt:1});
  await dispatchTool(db,student,"submit_student_answer",{release:1,mode:"homework",idx:1,answer:"۹"});

  // یک ارجاع باز برای سارا ثبت شود
  await dispatchTool(db,student,"escalate_to_human",{category:"stuck-learning",summary:"در جمع مهره‌ها گیر کردم.",release:1});

  // ۲. تشخیص بدفهمی کلاس (فقط معلم)
  await assert.rejects(dispatchTool(db,student,"diagnose_class_misconceptions",{release:1}),{status:403});
  await assert.rejects(dispatchTool(db,parent,"diagnose_class_misconceptions",{release:1}),{status:403});
  const diag = await dispatchTool(db,teacher,"diagnose_class_misconceptions",{release:1});
  assert.equal(diag.classId,"c1");
  assert.equal(diag.openEscalationsCount,1);
  assert.ok(diag.hardestQuestions.length >= 2);
  assert.equal(diag.hardestQuestions[0].scaffoldCount,3);
  assert.ok(diag.studentsNeedingAttention.some(x => x.learner === "s1"));
  assert.ok(diag.remedialPlan.includes("جمع مهره‌ها"));

  // ۳. برنامه‌ریزی مرور فاصله‌دار و بازگشت پس از غیبت (شبیه‌سازی ۵ روز بعد با پارامتر now)
  const fiveDaysLater = Date.now() + 5 * 86_400_000;
  const review = await dispatchTool(db,student,"plan_spaced_review",{now:fiveDaysLater});
  assert.equal(review.returningAfterAbsence,true);
  assert.ok(review.absenceDays >= 5);
  assert.ok(review.queue.length >= 1 && review.queue.length <= 3);
  assert.equal(review.queue[0].answer,undefined);
  assert.ok(review.summary.includes("خوش برگشتی"));

  // ۴. تشویق تربیتی معلم (و رد اطلاعات شخصی)
  await assert.rejects(
    dispatchTool(db,teacher,"record_pedagogical_praise",{learner:"s1",trait:"persistence",message:"شماره ۰۹۱۲۱۲۳۴۵۶۷"}),
    {status:422,message:"personal-info"}
  );
  const praise = await dispatchTool(db,teacher,"record_pedagogical_praise",{
    learner:"s1",trait:"persistence",message:"آفرین به پشتکارت که بعد از دو تلاش دوباره ادامه دادی.",visibleToParent:true
  });
  assert.equal(praise.kind,"praise");
  assert.equal(praise.trait,"persistence");

  // ۵. وقفهٔ هوشمند و هدف عادت مطالعه (بدون اثر منفی روی نمره)
  const breakRes = await dispatchTool(db,student,"set_learning_habit_or_break",{
    mood:"frustrated",habit:"هر روز ۱۰ دقیقه مرور مهره‌ها"
  });
  assert.equal(breakRes.gradePenalty,false);
  assert.equal(breakRes.mood,"frustrated");
  assert.equal(breakRes.suggestShortBreak,true);

  // ۶. راهنمای فعالیت خانگی برای والد (مخفی از دانش‌آموز)
  await assert.rejects(
    dispatchTool(db,teacher,"share_family_guidance",{learner:"s1",topic:"جمع",activity:"ایمیل بزن test@example.com"}),
    {status:422,message:"personal-info"}
  );
  const tip = await dispatchTool(db,teacher,"share_family_guidance",{
    learner:"s1",topic:"جمع مهره‌ها",activity:"امشب با ۵ لوبیا یا مهره یک بازی جمع دو دقیقه‌ای در خانه انجام دهید."
  });
  assert.equal(tip.kind,"family-tip");
  assert.equal(tip.visibleToStudent,false);
  assert.equal(tip.visibleToParent,true);

  // ۷. دفترچهٔ تربیتی با تفکیک دقیق نقش‌ها
  const sJournal = await dispatchTool(db,student,"get_pedagogical_journal",{});
  assert.ok(sJournal.notes.some(n => n.kind === "praise"));
  assert.ok(sJournal.notes.some(n => n.kind === "habit-goal"));
  assert.ok(!sJournal.notes.some(n => n.kind === "family-tip"));

  const p1Journal = await dispatchTool(db,parent,"get_pedagogical_journal",{});
  assert.ok(p1Journal.notes.some(n => n.kind === "praise"));
  assert.ok(p1Journal.notes.some(n => n.kind === "family-tip"));

  const p2Journal = await dispatchTool(db,otherParent,"get_pedagogical_journal",{});
  assert.equal(p2Journal.notes.length,0);

  const tJournal = await dispatchTool(db,teacher,"get_pedagogical_journal",{classId:"c1"});
  assert.ok(tJournal.notes.length >= 3);
  assert.equal(tJournal.openEscalations.length,1);

  // پس از ثبت نظر نهایی معلم، داربست روی آن سؤال بسته می‌شود (409 already-closed)
  await dispatchTool(db,teacher,"record_teacher_review",{release:1,learner:"s1",mode:"practice",idx:0,attempt:2,score:18,verdict:"correct",feedback:"خوب بود"});
  await assert.rejects(
    dispatchTool(db,student,"scaffold_student_step",{release:1,mode:"practice",idx:0,rung:2}),
    {status:409,message:"already-closed"}
  );
  sql.close();
});

test("اجرای گفت‌وگویی ابزارهای تربیتی روی HTTP بدون تماس با مدل بیرونی", async t => {
  let upstreamCalls = 0;
  const upstream = http.createServer(async (req,res) => {
    upstreamCalls++;
    for await (const _ of req) { void _; }
    res.setHeader("Content-Type","application/json");
    res.end(JSON.stringify({choices:[{message:{content:"پاسخ مدل"}}]}));
  });
  upstream.listen(0,"127.0.0.1");
  await once(upstream,"listening");
  t.after(() => upstream.close());

  const probe = http.createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(),"slvr-pedagogy-http-"));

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
  const pass = "PedPass#2026!";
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

  // انتشار درس
  await api("/api/school/studio",{action:"save",kind:"question",id:"q1",rev:0,content:{prompt:"۲+۳؟",answer:"۵"}},tCookie);
  await api("/api/school/studio",{action:"save",kind:"lesson",id:"l1",rev:0,content:{
    title:"جمع",goal:"جمع ساده",body:"بشمار.",questions:["q1"],modes:["practice"]
  }},tCookie);
  const prev = await api("/api/school/studio",{action:"preview",id:"l1",classId},tCookie);
  await api("/api/school/studio",{action:"publish",id:"l1",classId,approved:true,signature:prev.data.signature},tCookie);

  // دانش‌آموز خسته می‌شود -> وقفهٔ هوشمند در گفت‌وگو
  const sBreak = await api("/api/tutor/conversation",{text:"خیلی خسته شدم، یکم استراحت می‌خواهم"},sCookie);
  assert.equal(sBreak.status,200);
  assert.equal(sBreak.data.source,"agent-tool");
  assert.equal(sBreak.data.toolResult.tool,"set_learning_habit_or_break");
  assert.equal(sBreak.data.toolResult.data.gradePenalty,false);

  // دانش‌آموز برنامه مرور می‌خواهد
  const sReview = await api("/api/tutor/conversation",{text:"برنامه مرور امروز چیه؟"},sCookie);
  assert.equal(sReview.status,200);
  assert.equal(sReview.data.toolResult.tool,"plan_spaced_review");

  // معلم توصیهٔ خانگی می‌گذارد و بعد تحلیل بدفهمی کلاس را در گفت‌وگو می‌خواهد
  const tipRes = await api("/api/school/agent-tools",{
    tool:"share_family_guidance",
    args:{learner:idOf("student1"),topic:"جمع مهره‌ها",activity:"با مهره‌های رنگی ۵ دقیقه جمع تمرین کنید."}
  },tCookie);
  assert.equal(tipRes.status,200);

  const tDiag = await api("/api/tutor/conversation",{text:"تحلیل بدفهمی‌های کلاس را بده"},tCookie);
  assert.equal(tDiag.status,200);
  assert.equal(tDiag.data.toolResult.tool,"diagnose_class_misconceptions");

  // والد در گفت‌وگو توصیه معلم برای خانه را می‌بیند
  const pJournal = await api("/api/tutor/conversation",{text:"توصیه معلم برای خانه چیه؟"},pCookie);
  assert.equal(pJournal.status,200);
  assert.equal(pJournal.data.toolResult.tool,"get_pedagogical_journal");
  assert.equal(pJournal.data.toolResult.data.notes.length,2);
  assert.ok(pJournal.data.reply.text.includes("مهره‌های رنگی"));

  // هیچ تماس اضافی با مدل بیرونی برقرار نشده است
  assert.equal(upstreamCalls,0);
});
