"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {DatabaseSync}=require("node:sqlite");
const tutor=require("./dist/tutor-engine.js");
const lesson=require("./dist/reference-engine.js");
const {referenceStore}=require("./reference-store.cjs");
const {localGuide}=require("./teaching-cards.cjs");
test("راهنمای محلی موضوع و منبع پاسخ را حفظ می‌کند",()=>{
 const skill=tutor.skills[1];
 assert.equal(localGuide("درباره‌ی خودرو توضیح بده.",skill,"lesson").reply.move,"redirect");
 assert.equal(localGuide("توضیح بده.",skill,"lesson").reply.move,"explain");
 const zero=localGuide("چرا مخرج نمی‌تواند صفر باشد؟",skill,"lesson");
 assert.equal(zero.source,"lesson-card");assert.equal(zero.card,"zero-denominator");
 assert.equal(localGuide("مخرج بزرگ‌تر شد",skill,"practice").card,"compare-denominators");
});
const act=(s,tool,value,t=0)=>lesson.act(s,{tool,value},t);
test("خطای جمع مخرج‌ها، راهنما، انتقال مستقل و یادداری",()=>{
 let s=lesson.initial();
 assert.deepEqual(lesson.view(s).bars,[{count:5,lit:1},{count:5,lit:2}]);
 s=act(s,"answer","۳/۱۰");assert.match(s.message,/مخرج/);
 s=act(s,"example");s=act(s,"answer","سه پنجم");assert.equal(s.trace.at(-1).outcome,"با راهنمایی");
 s=act(s,"next");assert.deepEqual(lesson.view(s).bars,[]);
 for(const tool of ["hint","example","coach","next","retain"])assert.throws(()=>act(s,tool),/tool-unavailable/);
 assert.throws(()=>act(s,"answer","سه"),/answer-format/);
 s=act(s,"answer","۶/۷");assert.equal(s.trace.at(-1).outcome,"مستقل");
 assert.throws(()=>act(s,"retain",null,s.due-1));s=act(s,"retain",null,s.due);
 assert.equal(lesson.view(s).phase,"سنجش یادداری");
 const q=tutor.classwork(2,5);s=act(s,"answer",q.n+"/"+q.d);
 assert.equal(s.stage,"archived");
});
test("پاسخ‌های هم‌ارز و سه خطای پیاپی",()=>{
 for(const a of ["3/5","۳/۵","٣/٥","شش دهم","سه پنجم"])assert.equal(act(lesson.initial(),"answer",a).trace[0].outcome,"مستقل");
 let s=lesson.initial();for(let i=0;i<3;i++)s=act(s,"answer","۱/۹");
 assert.equal(s.ready,true);assert.equal(s.trace.at(-1).outcome,"برای مرور");
});
test("در سنجش درخواست مثال از مهارت دیگر هم جواب تولید نمی‌کند",()=>{
 for(const phase of ["assessment","diagnosis"])for(const question of ["مخرج چیه؟","جمع کسر چطور است؟","مقایسه چگونه است؟","مثال بزن"]){
 const s={...tutor.initial(),phase};const r=tutor.say(s,question);assert.equal(r.state,s);assert.doesNotMatch(r.text,/\d|[۰-۹]/);
 }
});
test("ذخیره، بازگشت، تکرار درخواست و دسترسی نقش‌ها",()=>{
 const db=new DatabaseSync(":memory:");db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER); CREATE TABLE classes(id INTEGER,teacher_id INTEGER);CREATE TABLE enrollment(class_id INTEGER,student_id INTEGER);CREATE TABLE family(parent_id INTEGER,student_id INTEGER);INSERT INTO users VALUES(1,'آزمایشی',1),(2,'هم‌کلاسی',1);INSERT INTO classes VALUES(1,8);INSERT INTO enrollment VALUES(1,1);INSERT INTO family VALUES(9,1)");
 const repo=referenceStore(db);const msg={id:"test-event-1",revision:0,tool:"answer",value:"۳/۱۰"};
 const first=repo.turn(1,msg);assert.deepEqual(repo.turn(1,msg),first);assert.deepEqual(referenceStore(db).get(1),first);
 assert.throws(()=>repo.turn(1,{...msg,id:"test-event-2"}),/session-changed/);
 assert.throws(()=>repo.turn(1,{...msg,value:"۳/۵"}),/session-changed/);
 const forged=repo.turn(2,{...msg,source:"جعلی",latency:20});assert.equal(forged.trace[0].source,undefined);
 for(const [role,id,count] of [["teacher",8,1],["teacher",7,0],["parent",9,1],["parent",7,0],["student",2,1],["admin",5,0]])assert.equal(repo.reports({role,id}).length,count);
 db.close();
});
