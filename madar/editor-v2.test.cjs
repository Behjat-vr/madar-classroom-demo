"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {DatabaseSync} = require("node:sqlite");
const {studio} = require("./lesson-studio.cjs");
const {dispatchTool} = require("./agent-tools.cjs");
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

test("ارتقای فاز ۱ ادیتور: متادیتای سؤال، جست‌وجو، بایگانی ایمن، تکثیر، تاریخچهٔ انتشار، بازگردانی پیش‌نویس و فیلتر گزارش", async () => {
  const {sql,db} = memoryDb();
  const teacher = {role:"teacher",owner:"t1",classes:[{id:"c1",name:"سوم الف"},{id:"c2",name:"سوم ب"}]};
  const student = {role:"student",owner:"s1",name:"سارا",classes:[{id:"c1",name:"سوم الف"}]};
  const parent = {role:"parent",owner:"p1",children:["s1"],classes:[]};

  // ۱. متادیتای اختیاری سؤال (چندگزینه‌ای، سختی، برچسب، بارم) + اعتبارسنجی
  await assert.rejects(
    studio(db,teacher,{action:"save",kind:"question",id:"bad1",rev:0,content:{prompt:"سؤال؟",answer:"۱",type:"mcq",options:["فقط یکی"]}}),
    {status:400}
  );
  await assert.rejects(
    studio(db,teacher,{action:"save",kind:"question",id:"bad2",rev:0,content:{prompt:"سؤال؟",answer:"۱",points:25}}),
    {status:400}
  );
  await studio(db,teacher,{action:"save",kind:"question",id:"q1",rev:0,content:{
    prompt:"حاصل ۱/۴ + ۲/۴ کدام است؟",answer:"۳/۴",type:"mcq",options:["۱/۴","۲/۴","۳/۴","۴/۴"],difficulty:2,tags:["کسر","جمع"],points:5
  }});
  await studio(db,teacher,{action:"save",kind:"question",id:"q2",rev:0,content:{
    prompt:"دو به اضافهٔ سه چند است؟",answer:"۵",difficulty:1,tags:["جمع"]
  }});

  // ۲. جست‌وجو و فیلتر روی list
  const byTag = await studio(db,teacher,{action:"list",tag:"کسر"});
  assert.equal(byTag.items.length,1);
  assert.equal(byTag.items[0].id,"q1");
  assert.equal(byTag.items[0].type,"mcq");
  assert.equal(byTag.items[0].points,5);

  const byDiff = await studio(db,teacher,{action:"list",difficulty:1});
  assert.equal(byDiff.items.length,1);
  assert.equal(byDiff.items[0].id,"q2");

  const bySearch = await studio(db,teacher,{action:"list",search:"اضافه"});
  assert.equal(bySearch.items.length,1);
  assert.equal(bySearch.items[0].id,"q2");

  // ۳. ساخت و انتشار نسخه ۱ و سپس ویرایش و انتشار نسخه ۲
  await studio(db,teacher,{action:"save",kind:"lesson",id:"l1",rev:0,content:{
    title:"کسرهای هم‌مخرج",goal:"جمع کسرها",body:"مخرج ثابت می‌ماند و صورت‌ها جمع می‌شوند.",
    questions:["q1","q2"],modes:["practice","homework"]
  }});
  const prev1 = await studio(db,teacher,{action:"preview",id:"l1",classId:"c1"});
  await studio(db,teacher,{action:"publish",id:"l1",classId:"c1",approved:true,signature:prev1.signature});

  await studio(db,teacher,{action:"save",kind:"lesson",id:"l1",rev:1,content:{
    title:"کسرهای هم‌مخرج (نسخهٔ دوم)",goal:"جمع کسرها با مثال تازه",body:"صورت‌ها را جمع کن.",
    questions:["q1"],modes:["both"]
  }});
  const prev2 = await studio(db,teacher,{action:"preview",id:"l1",classId:"c1"});
  await studio(db,teacher,{action:"publish",id:"l1",classId:"c1",approved:true,signature:prev2.signature});

  // ۴. تاریخچهٔ انتشار (هم از studio و هم از ابزار list_lesson_releases) و بازگردانی نسخهٔ ۱ به پیش‌نویس جدید
  const relList = await dispatchTool(db,teacher,"list_lesson_releases",{lesson:"l1",classId:"c1"});
  assert.equal(relList.releases.length,2);
  assert.equal(relList.releases[0].release,2);
  assert.equal(relList.releases[1].release,1);
  assert.equal(relList.releases[1].questionCount,2);

  const restored = await studio(db,teacher,{action:"restore-draft",release:1,newId:"l1-restored"});
  assert.equal(restored.id,"l1-restored");
  assert.equal(restored.fromRelease,1);
  assert.equal(restored.questionCount,2);

  // ۵. تکثیر (duplicate) و بایگانی ایمن (archive/restore) بدون آسیب به نسخهٔ منتشرشدهٔ دانش‌آموز
  const dup = await studio(db,teacher,{action:"duplicate",id:"l1",newId:"l1-copy"});
  assert.equal(dup.id,"l1-copy");
  assert.ok(dup.content.title.endsWith("(کپی)"));

  const arch = await studio(db,teacher,{action:"archive",id:"l1"});
  assert.equal(arch.archived,true);
  const activeList = await studio(db,teacher,{action:"list"});
  assert.ok(!activeList.items.some(i => i.id === "l1"));
  const fullList = await studio(db,teacher,{action:"list",includeArchived:true});
  assert.ok(fullList.items.some(i => i.id === "l1" && i.archivedAt));

  // نسخهٔ منتشرشده همچنان برای دانش‌آموز قابل خواندن و پاسخ‌دهی است
  const studentLessons = await studio(db,student,{action:"list"});
  assert.ok(studentLessons.lessons.some(l => l.release === 2));

  const unarch = await studio(db,teacher,{action:"restore",id:"l1"});
  assert.equal(unarch.archived,false);
  assert.ok((await studio(db,teacher,{action:"list"})).items.some(i => i.id === "l1"));

  // ۶. فیلترهای گزارش (فقط در انتظار بررسی معلم، کلاس، دانش‌آموز، حالت)
  await studio(db,student,{action:"answer",release:1,mode:"practice",idx:0,answer:"۳/۴"});
  await studio(db,student,{action:"answer",release:1,mode:"homework",idx:1,answer:"توضیح متنی برای معلم"},async () => {
    throw Error("offline");
  });

  const onlyReview = await dispatchTool(db,teacher,"get_progress_report",{classId:"c1",onlyNeedsReview:true});
  assert.equal(onlyReview.results.length,1);
  assert.equal(onlyReview.results[0].verdict,"review");

  const emptyClass = await dispatchTool(db,teacher,"get_progress_report",{classId:"c2"});
  assert.equal(emptyClass.results.length,0);

  // والد نمی‌تواند گزارش فرزند نامرتبط را فیلتر کند
  await assert.rejects(
    dispatchTool(db,parent,"get_progress_report",{learner:"s2"}),
    {status:403,message:"forbidden"}
  );
  const childReport = await dispatchTool(db,parent,"get_progress_report",{learner:"s1",mode:"practice"});
  assert.equal(childReport.results.length,1);
  assert.equal(childReport.results[0].verdict,"correct");
  sql.close();
});
