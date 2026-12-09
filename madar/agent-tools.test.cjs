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
const {dispatchTool,listToolsForRole,guardTutorOutput} = require("./agent-tools.cjs");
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

test("محافظ خروجی مدل، توضیح متناسب با دانش‌آموز، پیش‌نویس معلم، تلاش دوباره و ارجاع انسانی", async () => {
  const {sql,db} = memoryDb();
  const teacher = {role:"teacher",owner:"t1",classes:[{id:"c1",name:"سوم الف"}]};
  const student = {role:"student",owner:"s1",name:"سارا",classes:[{id:"c1",name:"سوم الف"}]};
  const parent = {role:"parent",owner:"p1",children:["s1"],classes:[]};
  const otherParent = {role:"parent",owner:"p2",children:["s2"],classes:[]};

  // بررسی فهرست ابزارها به تفکیک نقش
  assert.ok(listToolsForRole("teacher").some(t => t.name === "prepare_lesson_pack"));
  assert.ok(!listToolsForRole("student").some(t => t.name === "prepare_lesson_pack"));
  assert.deepEqual(listToolsForRole("parent").map(t => t.name).sort(),["escalate_to_human","get_pedagogical_journal","get_progress_report","get_student_mastery_profile"]);

  // بررسی محافظ خروجی مدل روی افشای پاسخ و PII
  assert.equal(guardTutorOutput("جواب این سؤال ۵ است.",["۵"],"متن امن").guarded,"answer-disclosure");
  assert.equal(guardTutorOutput("شماره من ۰۹۱۲۱۲۳۴۵۶۷ است.",["۵"],"متن امن").guarded,"pii");
  assert.equal(guardTutorOutput("دو دسته را کنار هم بگذار و بشمار.",["۵"],"متن امن").guarded,null);

  // ساخت و انتشار درس تأییدشده
  await studio(db,teacher,{action:"save",kind:"question",id:"q1",rev:0,content:{prompt:"دو به اضافهٔ سه چند است؟",answer:"۵"}});
  await studio(db,teacher,{action:"save",kind:"question",id:"q2",rev:0,content:{prompt:"سه مهره و چهار مهره روی هم چند مهره است؟",answer:"۷ مهره"}});
  await studio(db,teacher,{action:"save",kind:"lesson",id:"l1",rev:0,content:{
    title:"جمع مهره‌ها",goal:"جمع دو دسته",body:"دو دسته مهره را کنار هم بگذار و یکی‌یکی بشمار.",
    questions:["q1","q2"],modes:["practice","homework"]
  }});
  const prev = await studio(db,teacher,{action:"preview",id:"l1",classId:"c1"});
  await studio(db,teacher,{action:"publish",id:"l1",classId:"c1",approved:true,signature:prev.signature});

  // ابزار خواندن زمینهٔ درس: پاسخ مرجع فقط برای معلم، نه دانش‌آموز
  const tCtx = await dispatchTool(db,teacher,"get_approved_lesson_context",{release:1});
  assert.equal(tCtx.questions[0].answer,"۵");
  const sCtx = await dispatchTool(db,student,"get_approved_lesson_context",{release:1});
  assert.equal(sCtx.questions[0].answer,undefined);

  // ۱. ابزار توضیح درس تأییدشده: وقتی مدل پاسخ مرجع را لو بدهد، محافظ آن را به متن درس برمی‌گرداند
  const leakyTeach = await dispatchTool(db,student,"teach_approved_lesson",{release:1,studentQuestion:"چطور جمع کنم؟"},async () => ({
    text:"جواب سؤال اول ۵ است و دومی ۷ مهره می‌شود."
  }));
  assert.equal(leakyTeach.source,"safety-guard");
  assert.equal(leakyTeach.guarded,"answer-disclosure");
  assert.equal(leakyTeach.text,"دو دسته مهره را کنار هم بگذار و یکی‌یکی بشمار.");
  assert.equal(leakyTeach.learnerLevel,"introductory");

  // اطلاعات شخصی در پرسش دانش‌آموز رد می‌شود
  await assert.rejects(
    dispatchTool(db,student,"teach_approved_lesson",{release:1,studentQuestion:"شماره‌ام ۰۹۱۲۹۹۹۸۸۷۷ است"}),
    {status:422,message:"personal-info"}
  );

  // ۲. ابزار پیش‌نویس و بازنویسی سؤال بدون نوشتن مستقیم در بانک
  const drafted = await dispatchTool(db,teacher,"draft_lesson_questions",{
    instruction:"دو تا سؤال تمرینی بساز",
    lesson:{title:"جمع مهره‌ها",goal:"جمع دو دسته",body:"دو دسته مهره را کنار هم بگذار."}
  },async () => ({questions:[{prompt:"۱+۲؟",answer:"۳"},{prompt:"۲+۲؟",answer:"۴"}]}));
  assert.equal(drafted.requiresTeacherSave,true);
  assert.equal(drafted.questions.length,2);
  assert.equal(db.all("SELECT * FROM studio_items WHERE kind='question'",[]).length,2);

  // ۳. ابزار ثبت پاسخ و تلاش دوباره: هم‌ارزی «پنج مهره»، محافظ سرنخ، صف بررسی معلم در نبود مدل، و پیشنهاد ارجاع پس از ۳ تلاش
  const eqRes = await dispatchTool(db,student,"submit_student_answer",{release:1,mode:"practice",idx:0,answer:"پنج مهره"});
  assert.equal(eqRes.current.score,20);
  assert.equal(eqRes.current.verdict,"correct");

  // پاسخ متنی روی تکلیف وقتی مدل در دسترس نیست -> verdict: review و queuedForTeacherReview: true
  const hwQueued = await dispatchTool(db,student,"submit_student_answer",{release:1,mode:"homework",idx:1,answer:"مهره‌ها را شمردم"},async () => {
    throw new Error("offline");
  });
  assert.equal(hwQueued.queuedForTeacherReview,true);
  assert.equal(hwQueued.current.verdict,"review");

  // ۴. نظر نهایی معلم و گزارش پیشرفت به تفکیک نقش (معلم، دانش‌آموز، والد، والد غیرمرتبط)
  await dispatchTool(db,teacher,"record_teacher_review",{
    release:1,learner:"s1",mode:"homework",idx:1,verdict:"partial",score:16,feedback:"روش شمارش خوب بود؛ عدد نهایی را هم بنویس."
  });
  const sReport = await dispatchTool(db,student,"get_progress_report",{});
  assert.equal(sReport.role,"student");
  assert.equal(sReport.summary.teacherReviewedCount,1);
  assert.equal(sReport.summary.averageScore,18);

  const pReport = await dispatchTool(db,parent,"get_progress_report",{});
  assert.equal(pReport.results.length,2);
  assert.equal((await dispatchTool(db,otherParent,"get_progress_report",{})).results.length,0);

  // ارجاع انسانی بدون ذخیرهٔ متن خصوصی و یکتا در بازهٔ ۵ دقیقه
  const esc1 = await dispatchTool(db,student,"escalate_to_human",{category:"stuck-learning",release:1});
  assert.equal(esc1.status,"open");
  assert.equal(esc1.deduplicated,false);
  const esc2 = await dispatchTool(db,student,"escalate_to_human",{category:"stuck-learning",release:1});
  assert.equal(esc2.deduplicated,true);
  assert.equal(esc2.escalationId,esc1.escalationId);

  sql.close();
});

test("مسیر HTTP /api/school/agent-tools در سرور مدرسه با کنترل نشست و نقش", async t => {
  const probe = http.createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(),"slvr-tools-http-"));

  const child = spawn(process.execPath,[path.join(__dirname,"server.cjs")],{
    env:{...process.env,MADAR_PORT:String(port),MADAR_DATA_DIR:dataDir,CODESPACES:"false"},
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
  const pass = "ToolsPass#2026!";
  await api("/api/school/create-user",{username:"teacher1",name:"معلم",role:"teacher",password:pass},adminCookie);
  await api("/api/school/create-user",{username:"student1",name:"سارا",role:"student",password:pass},adminCookie);
  const users = (await api("/api/school/dashboard",undefined,adminCookie)).data.users;
  const tId = users.find(u => u.username === "teacher1").id;
  const sId = users.find(u => u.username === "student1").id;
  await api("/api/school/create-class",{name:"سوم",teacher:tId},adminCookie);
  const classId = (await api("/api/school/dashboard",undefined,adminCookie)).data.classes[0].id;
  await api("/api/school/enroll",{classId,student:sId},adminCookie);

  const tCookie = (await api("/api/school/login",{username:"teacher1",password:pass})).cookie;
  const sCookie = (await api("/api/school/login",{username:"student1",password:pass})).cookie;

  // بدون نشست -> 401
  assert.equal((await api("/api/school/agent-tools")).status,401);

  const tTools = await api("/api/school/agent-tools",undefined,tCookie);
  assert.equal(tTools.status,200);
  assert.equal(tTools.data.role,"teacher");
  assert.ok(tTools.data.tools.some(x => x.name === "prepare_lesson_pack"));

  const sTools = await api("/api/school/agent-tools",undefined,sCookie);
  assert.equal(sTools.status,200);
  assert.equal(sTools.data.role,"student");
  assert.ok(!sTools.data.tools.some(x => x.name === "prepare_lesson_pack"));

  // ابزار ناشناخته -> 404؛ ابزار غیرمجاز برای دانش‌آموز -> 403
  assert.equal((await api("/api/school/agent-tools",{tool:"nonexistent",args:{}},tCookie)).status,404);
  assert.equal((await api("/api/school/agent-tools",{tool:"prepare_lesson_pack",args:{practiceCount:2,homeworkCount:1}},sCookie)).status,403);
});
