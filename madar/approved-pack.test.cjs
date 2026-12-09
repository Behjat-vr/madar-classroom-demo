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
const schema = require("./studio-schema.cjs");

function memoryDb() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(schema.content);
  return {
    sql,
    db:{
      all:(q,v) => sql.prepare(q).all(...v),
      run:(q,v) => sql.prepare(q).run(...v).changes,
      transaction(fn) {
        sql.exec("BEGIN");
        try { const r = fn(); sql.exec("COMMIT"); return r; }
        catch (e) { sql.exec("ROLLBACK"); throw e; }
      }
    }
  };
}

test("رفع ابهام کلاس/درس، رعایت جایگاه سؤال‌های نسخهٔ منتشرشده و گزارش دقیق کمبود", async () => {
  const {sql,db} = memoryDb();
  const teacher = {role:"teacher",owner:"t1",classes:[{id:"c1",name:"سوم الف"},{id:"c2",name:"سوم ب"}]};
  const call = (b,a = teacher) => studio(db,a,b);

  // انتشار دو درس در کلاس c1 و یک درس در کلاس c2
  await call({action:"save",kind:"question",id:"q1",rev:0,content:{prompt:"۲+۳ چند است؟",answer:"۵"}});
  await call({action:"save",kind:"question",id:"q2",rev:0,content:{prompt:"۱+۴ چند است؟",answer:"۵"}});
  await call({action:"save",kind:"question",id:"q3",rev:0,content:{prompt:"۳+۴ چند است؟",answer:"۷"}});
  await call({action:"save",kind:"lesson",id:"l1",rev:0,content:{
    title:"جمع تا ده",goal:"جمع دو عدد",body:"دو دسته مهره را کنار هم بگذار.",
    questions:["q1","q2","q3"],modes:["practice","both","homework"]
  }});
  await call({action:"save",kind:"lesson",id:"l2",rev:0,content:{
    title:"کسرهای ساده",goal:"خواندن کسر",body:"نوار را به قسمت‌های مساوی تقسیم کن.",
    questions:["q1"],modes:["practice"]
  }});

  const p1 = await call({action:"preview",id:"l1",classId:"c1"});
  await call({action:"publish",id:"l1",classId:"c1",approved:true,signature:p1.signature});
  const p2 = await call({action:"preview",id:"l2",classId:"c1"});
  await call({action:"publish",id:"l2",classId:"c1",approved:true,signature:p2.signature});
  const p3 = await call({action:"preview",id:"l1",classId:"c2"});
  await call({action:"publish",id:"l1",classId:"c2",approved:true,signature:p3.signature});

  // ۱. بدون مشخص‌کردن کلاس (هر دو کلاس درس منتشرشده دارند) -> 409 ambiguous-class
  await assert.rejects(
    call({action:"prepare-pack",instruction:"برای همین درس، از سؤال‌های تأییدشده‌اش دو تمرین و یک تکلیف آماده کن."}),
    err => err.status === 409 && err.message === "ambiguous-class" && err.details.candidates.length === 2
  );

  // ۲. با مشخص‌کردن c1 که دو درس منتشرشده دارد ولی بدون درس -> 409 ambiguous-lesson
  await assert.rejects(
    call({action:"prepare-pack",classId:"c1",instruction:"برای همین درس، از سؤال‌های تأییدشده‌اش دو تمرین و یک تکلیف آماده کن."}),
    err => err.status === 409 && err.message === "ambiguous-lesson" && err.details.candidates.length === 2
  );

  // ۳. تغییر پیش‌نویس q1 پس از انتشار نباید روی نسخهٔ منتشرشدهٔ l1 اثر بگذارد
  await call({action:"save",kind:"question",id:"q1",rev:1,content:{prompt:"سؤال ویرایش‌شدهٔ منتشرنشده؟",answer:"۹۹"}});

  // ۴. انتخاب دقیق ۲ تمرین و ۱ تکلیف با رعایت جایگاه (q1:practice, q2:both -> practice, q3:homework -> homework)
  const draft = await call({
    action:"prepare-pack",
    classId:"c1",
    lesson:"l1",
    instruction:"برای همین درس، از سؤال‌های تأییدشده‌اش دو تمرین و یک تکلیف آماده کن."
  });
  assert.equal(draft.status,"draft");
  assert.equal(draft.deduplicated,false);
  assert.equal(draft.counts.practice,2);
  assert.equal(draft.counts.homework,1);
  assert.deepEqual(draft.practice.map(q => q.idx),[0,1]);
  assert.deepEqual(draft.homework.map(q => q.idx),[2]);
  assert.equal(draft.practice[0].prompt,"۲+۳ چند است؟");
  assert.equal(draft.practice[0].answer,"۵");

  // ۵. کمبود دقیق: درخواست ۲ تمرین و ۲ تکلیف (فقط ۱ سؤال مشترک both موجود است -> shared shortfall = 1)
  await assert.rejects(
    call({action:"prepare-pack",classId:"c1",lesson:"l1",practiceCount:2,homeworkCount:2}),
    err => err.status === 422 && err.message === "insufficient-questions" && err.details.shortfall.shared === 1
  );

  // ۶. کمبود دقیق: درخواست ۳ تمرین و ۱ تکلیف -> practice shortfall = 1
  await assert.rejects(
    call({action:"prepare-pack",classId:"c1",lesson:"l1",practiceCount:3,homeworkCount:1}),
    err => err.status === 422 && err.message === "insufficient-questions" && err.details.shortfall.practice === 1
  );

  sql.close();
});

test("گردش سرتاسری HTTP در سرور مدرسه با معلم، دانش‌آموز و والد (تأیید، یکتایی، حفاظت پاسخ مرجع و دسترسی والد)", async t => {
  const probe = http.createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(),"slvr-pack-e2e-"));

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
  await Promise.race([once(child.stdout,"data"),once(child,"exit").then(() => { throw new Error("Server exited early"); })]);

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
  const pass = "SchoolPass#2026!";
  for (const [username,name,role] of [
    ["teacher1","خانم رضایی","teacher"],
    ["student1","سارا","student"],
    ["parent1","مادر سارا","parent"],
    ["parent2","والد غیرمرتبط","parent"]
  ]) assert.equal((await api("/api/school/create-user",{username,name,role,password:pass},adminCookie)).status,200);

  const users = (await api("/api/school/dashboard",undefined,adminCookie)).data.users;
  const idOf = u => users.find(x => x.username === u).id;
  const teacherId = idOf("teacher1"), studentId = idOf("student1"), parent1Id = idOf("parent1");

  await api("/api/school/create-class",{name:"سوم الف",teacher:teacherId},adminCookie);
  const classId = (await api("/api/school/dashboard",undefined,adminCookie)).data.classes[0].id;
  await api("/api/school/enroll",{classId,student:studentId},adminCookie);
  await api("/api/school/link-parent",{parent:parent1Id,student:studentId},adminCookie);

  const teacherCookie = (await api("/api/school/login",{username:"teacher1",password:pass})).cookie;
  const studentCookie = (await api("/api/school/login",{username:"student1",password:pass})).cookie;
  const parent1Cookie = (await api("/api/school/login",{username:"parent1",password:pass})).cookie;
  const parent2Cookie = (await api("/api/school/login",{username:"parent2",password:pass})).cookie;

  // ۱. معلم سه سؤال تأییدشده و یک درس می‌سازد و برای کلاس منتشر می‌کند
  const studioCall = (body,cookie) => api("/api/school/studio",body,cookie);
  await studioCall({action:"save",kind:"question",id:"q-add-1",rev:0,content:{prompt:"دو به اضافهٔ سه چند است؟",answer:"۵"}},teacherCookie);
  await studioCall({action:"save",kind:"question",id:"q-add-2",rev:0,content:{prompt:"یک به اضافهٔ چهار چند است؟",answer:"۵"}},teacherCookie);
  await studioCall({action:"save",kind:"question",id:"q-hw-1",rev:0,content:{prompt:"سه مهره و چهار مهره روی هم چند مهره می‌شود؟",answer:"۷ مهره"}},teacherCookie);
  await studioCall({action:"save",kind:"lesson",id:"lesson-add",rev:0,content:{
    title:"جمع دو دسته",goal:"جمع اعداد یک‌رقمی با مهره",body:"دو دسته مهره را کنار هم بگذار و یکی‌یکی بشمار.",
    questions:["q-add-1","q-add-2","q-hw-1"],modes:["practice","both","homework"]
  }},teacherCookie);
  const preview = await studioCall({action:"preview",id:"lesson-add",classId},teacherCookie);
  assert.equal((await studioCall({action:"publish",id:"lesson-add",classId,approved:true,signature:preview.data.signature},teacherCookie)).status,200);

  // ۲. درخواست معلم با جملهٔ طبیعی فارسی (تک‌کلاس و تک‌درس -> زمینه خودکار از سرور پیدا می‌شود)
  const draft1 = await studioCall({
    action:"prepare-pack",
    instruction:"برای همین درس، از سؤال‌های تأییدشده‌اش دو تمرین و یک تکلیف آماده کن."
  },teacherCookie);
  assert.equal(draft1.status,200);
  assert.equal(draft1.data.status,"draft");
  assert.equal(draft1.data.counts.practice,2);
  assert.equal(draft1.data.counts.homework,1);
  assert.equal(draft1.data.homework[0].answer,"۷ مهره");

  // تکرار همان درخواست نباید پیش‌نویس تکراری بسازد
  const draft2 = await studioCall({
    action:"prepare-pack",
    instruction:"برای همین درس، از سؤال‌های تأییدشده‌اش دو تمرین و یک تکلیف آماده کن."
  },teacherCookie);
  assert.equal(draft2.status,200);
  assert.equal(draft2.data.deduplicated,true);
  assert.equal(draft2.data.packId,draft1.data.packId);

  // پیش از تأیید معلم، دانش‌آموز بستهٔ پیش‌نویس را نمی‌بیند و نمی‌تواند باز کند
  assert.equal((await studioCall({action:"list"},studentCookie)).data.packs.length,0);
  assert.equal((await studioCall({action:"teach",packId:draft1.data.packId},studentCookie)).status,403);

  // دانش‌آموز و والد اجازهٔ ساخت یا انتشار بسته ندارند
  assert.equal((await studioCall({action:"prepare-pack",practiceCount:2,homeworkCount:1},studentCookie)).status,403);
  assert.equal((await studioCall({action:"publish-pack",packId:draft1.data.packId,approved:true,signature:draft1.data.signature},parent1Cookie)).status,403);

  // ۳. انتشار بدون تأیید صریح رد می‌شود؛ تأیید صریح و تکرار تأیید Idempotent است
  assert.equal((await studioCall({action:"publish-pack",packId:draft1.data.packId,approved:false,signature:draft1.data.signature},teacherCookie)).status,409);
  const pub1 = await studioCall({action:"publish-pack",packId:draft1.data.packId,approved:true,signature:draft1.data.signature},teacherCookie);
  assert.equal(pub1.status,200);
  assert.equal(pub1.data.status,"published");
  assert.equal(pub1.data.deduplicated,false);

  const pub2 = await studioCall({action:"publish-pack",packId:draft1.data.packId,approved:true,signature:draft1.data.signature},teacherCookie);
  assert.equal(pub2.status,200);
  assert.equal(pub2.data.deduplicated,true);
  assert.equal(pub2.data.approvedAt,pub1.data.approvedAt);

  // ۴. دانش‌آموز بستهٔ منتشرشده را می‌بیند (بدون افشای پاسخ مرجع «۷ مهره»!)، تمرین‌ها و تکلیف را حل می‌کند
  const studentList = await studioCall({action:"list"},studentCookie);
  assert.equal(studentList.status,200);
  assert.equal(studentList.data.packs.length,1);
  assert.ok(!JSON.stringify(studentList.data.packs).includes("۷ مهره"));

  const taught = await studioCall({action:"teach",packId:draft1.data.packId},studentCookie);
  assert.equal(taught.status,200);
  assert.deepEqual(taught.data.tasks.map(x => x.mode),["practice","practice","homework"]);
  assert.ok(!JSON.stringify(taught.data).includes("۷ مهره"));

  // تمرین اول: اشتباه اول («۴») و تلاش دوبارهٔ درست («۵») -> پاسخ اول و فعلی هر دو حفظ می‌شوند
  const wrongFirst = await studioCall({action:"answer",packId:draft1.data.packId,mode:"practice",idx:0,answer:"۴"},studentCookie);
  assert.equal(wrongFirst.status,200);
  assert.equal(wrongFirst.data.answers[0].verdict,"incorrect");
  const retryRight = await studioCall({action:"answer",packId:draft1.data.packId,mode:"practice",idx:0,answer:"۵",afterAttempt:1},studentCookie);
  assert.equal(retryRight.status,200);
  assert.equal(retryRight.data.answers[0].verdict,"correct");

  // تمرین دوم: پاسخ معادل «پنج مهره» -> نمره کامل ۲۰
  const eqCount = await studioCall({action:"answer",packId:draft1.data.packId,mode:"practice",idx:1,answer:"پنج مهره"},studentCookie);
  assert.equal(eqCount.status,200);
  assert.equal(eqCount.data.answers.find(a => a.idx === 1).score,20);

  // تکلیف: پاسخ دانش‌آموز و ثبت نظر نهایی معلم
  await studioCall({action:"answer",packId:draft1.data.packId,mode:"homework",idx:2,answer:"هفت مهره"},studentCookie);
  const reviewed = await studioCall({
    action:"review",
    release:draft1.data.release,
    learner:String(studentId),
    mode:"homework",
    idx:2,
    verdict:"correct",
    score:19,
    feedback:"پاسخ تکلیف دقیق و خوانا بود."
  },teacherCookie);
  assert.equal(reviewed.status,200);

  // ۵. دانش‌آموز نمرهٔ نهایی خودش را می‌بیند؛ والد مرتبط فقط گزارش فرزند خودش را می‌بیند؛ والد غیرمرتبط چیزی نمی‌بیند
  const studentAfter = await studioCall({action:"teach",packId:draft1.data.packId},studentCookie);
  assert.equal(studentAfter.data.answers.find(a => a.mode === "homework").score,19);

  const parent1Report = await studioCall({action:"report"},parent1Cookie);
  assert.equal(parent1Report.status,200);
  assert.equal(parent1Report.data.length,3);
  const p1Practice0 = parent1Report.data.find(r => r.mode === "practice" && r.idx === 0);
  assert.equal(p1Practice0.first_answer,"۴");
  assert.equal(p1Practice0.answer,"۵");
  assert.equal(p1Practice0.attempt,2);
  assert.equal(parent1Report.data.find(r => r.mode === "homework").feedback,"پاسخ تکلیف دقیق و خوانا بود.");

  const parent2Report = await studioCall({action:"report"},parent2Cookie);
  assert.equal(parent2Report.status,200);
  assert.equal(parent2Report.data.length,0);
});
