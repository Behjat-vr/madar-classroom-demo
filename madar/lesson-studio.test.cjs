"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {DatabaseSync}=require("node:sqlite");
const {studio}=require("./lesson-studio.cjs");

test("teacher approval freezes the reviewed lesson and question versions for one class",async()=>{
  const sql=new DatabaseSync(":memory:");sql.exec(require("./studio-schema.cjs").content);
  const db={all:(q,v)=>sql.prepare(q).all(...v),run:(q,v)=>sql.prepare(q).run(...v).changes};
  const teacher={role:"teacher",owner:"t1",classes:[{id:1},{id:2}]};
  const student={role:"student",classes:[{id:1}]};
  const call=(b,a=teacher)=>studio(db,a,b);
  const save=(kind,id,rev,content)=>call({action:"save",kind,id,rev,content});
  await save("question","q",0,{prompt:"دو و سه؟",answer:"پنج"});
  await save("lesson","l",0,{title:"جمع",goal:"ترکیب دو دسته",body:"دو دسته را کنار هم بگذار.",questions:["q"]});
  const base={id:"l",classId:1};
  const old=await call({action:"preview",...base});
  const publish=signature=>({action:"publish",...base,approved:true,signature});
  assert.equal((await call({action:"list"},student)).lessons.length,0);
  await save("question","q",1,{prompt:"دو و چهار؟",answer:"شش"});
  await assert.rejects(call(publish(old.signature)),{status:409});
  await assert.rejects(save("question","q",1,{prompt:"قدیمی",answer:"قدیمی"}),{status:409});
  const {signature}=await call({action:"preview",...base});
  await assert.rejects(call({...publish(signature),approved:false}),{status:409});
  await assert.rejects(call(publish(signature),student),{status:403});
  await assert.rejects(call({...publish(signature),classId:3}),{status:403});
  await call(publish(signature));await call(publish(signature));
  await save("question","q",2,{prompt:"دو و پنج؟",answer:"هفت"});
  const lessons=(await call({action:"list"},student)).lessons;
  assert.equal(lessons.length,1);assert.deepEqual(lessons[0].questions,["دو و چهار؟"]);
  assert(!JSON.stringify(lessons).includes("شش"));
  assert.equal((await call({action:"list"},{...student,classes:[{id:2}]})).lessons.length,0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM studio_releases").get().n,1);
  const proposal=await studio(db,teacher,{action:"assist",kind:"question",instruction:"مثال بساز"},async()=>({prompt:"مثال؟",answer:"پاسخ",approved:true}));
  assert.deepEqual(proposal,{proposal:{prompt:"مثال؟",answer:"پاسخ"}});
  sql.close();
});

test("approved work is graded once and reports follow family and teacher scopes",async()=>{
  const sql=new DatabaseSync(":memory:");sql.exec(require("./studio-schema.cjs").content);
  const db={all:(q,v)=>sql.prepare(q).all(...v),run:(q,v)=>sql.prepare(q).run(...v).changes};
  const snapshot={title:"جمع",goal:"جمع دو عدد",body:"دو به اضافهٔ سه برابر پنج است.",questions:[{prompt:"۲+۳؟",answer:"۵"},{prompt:"۳+۴؟",answer:"۷"}]};
  db.run("INSERT INTO studio_releases VALUES(1,'1','teacher','lesson','v1',?,1)",[JSON.stringify(snapshot)]);
  const student={role:"student",owner:"s1",name:"دانش‌آموز نمونه",classes:[{id:1}]};
  const teacher={role:"teacher",owner:"teacher",classes:[{id:1}]};
  const parent={role:"parent",children:["s1"],classes:[]};
  const call=(actor,action,data={})=>studio(db,actor,{release:1,action,...data},async()=>{throw Error("offline");});
  const lesson=await call(student,"teach");assert.equal(lesson.text,snapshot.body);
  assert.deepEqual(lesson.tasks.map(t=>t.mode),["practice","homework"]);
  const practice={mode:"practice",idx:0,answer:"5"};
  assert.equal((await call(student,"answer",practice)).answers[0].verdict,"correct");
  assert.equal((await call(student,"answer",{...practice,answer:"9"})).answers[0].answer,"5");
  await call(student,"answer",{mode:"homework",idx:1,answer:"هفت"});
  const review={learner:"s1",mode:"homework",idx:1,verdict:"correct",feedback:"درست است"};
  await assert.rejects(call(parent,"review",review),{status:403});
  await call(teacher,"review",review);
  const updated={...review,verdict:"partial",score:17,revision:1,feedback:"بازخورد نهایی"};
  await call(teacher,"review",updated);
  await assert.rejects(call(teacher,"review",updated),{status:409});
  assert.equal((await call(student,"teach")).answers.find(a=>a.mode==="homework").score,17);
  assert.equal((await call(parent,"report")).find(a=>a.mode==="homework").feedback,updated.feedback);
  assert.equal((await call({...parent,children:["s2"]},"report")).length,0);
  assert.equal((await call({...teacher,owner:"other"},"report")).length,0);
  await assert.rejects(call({...student,owner:null},"answer",practice),{status:403});
  sql.close();
});

test("equivalent Persian counts earn full marks without a model",async()=>{
  const sql=new DatabaseSync(":memory:");sql.exec(require("./studio-schema.cjs").content);
  const db={all:(q,v)=>sql.prepare(q).all(...v),run:(q,v)=>sql.prepare(q).run(...v).changes};
  const lesson={title:"جمع",body:"تمرین جمع",questions:[{prompt:"دو به اضافهٔ سه چند است؟",answer:"۵"}]};
  db.run("INSERT INTO studio_releases VALUES(1,'c','t','l','v',?,1)",[JSON.stringify(lesson)]);
  for(const [answer,score] of [["۵",20],["پنج مهره",20],["شش مهره",null],["پنج متر",null]]){
    const actor={role:"student",owner:answer,classes:[{id:"c"}]};
    const result=await studio(db,actor,{action:"answer",release:1,mode:"homework",idx:0,answer});
    assert.equal(result.answers[0].score,score);
  }
  sql.close();
});

test("incorrect and partial attempts can improve, first answer survives retries and reviews",async()=>{
  const sql=new DatabaseSync(":memory:");sql.exec(require("./studio-schema.cjs").content);
  const db={all:(q,v)=>sql.prepare(q).all(...v),run:(q,v)=>sql.prepare(q).run(...v).changes};
  const lesson={title:"جمع",body:"دو دسته را کنار هم بگذار.",questions:[{prompt:"۲+۳؟",answer:"۵"}]};
  db.run("INSERT INTO studio_releases VALUES(1,'c','t','l','v',?,1)",[JSON.stringify(lesson)]);
  const student={role:"student",owner:"s",classes:[{id:"c"}]};
  const submit=(answer,afterAttempt)=>studio(db,student,{action:"answer",release:1,idx:0,mode:"practice",answer,afterAttempt},async(kind,instruction,context)=>{
    assert.equal(context.lesson.body,lesson.body);return {verdict:"partial",feedback:"روش را با هر دو دسته انجام بده."};
  });
  const first=(await submit("۴")).answers[0];assert.equal(first.score,0);assert.match(first.feedback,/دسته/);
  assert.equal((await submit("دو دسته",1)).answers[0].score,10);
  await assert.rejects(submit("۵",1),{status:409});
  assert.equal((await submit("۵",2)).answers[0].score,20);
  for(const actor of [{role:"teacher",owner:"t",classes:[{id:"c"}]},{role:"parent",children:["s"],classes:[]}]){
    const [row]=await studio(db,actor,{action:"report"});assert.equal(row.first_answer,"۴");assert.equal(row.first_verdict,"incorrect");assert.equal(row.attempt,3);assert.equal(row.score,20);
  }
  await assert.rejects(submit("۴",3),{status:409});
  sql.close();
});

test("the same bank question can have a different placement in each approved lesson",async()=>{
  const sql=new DatabaseSync(":memory:");sql.exec(require("./studio-schema.cjs").content);
  const db={all:(q,v)=>sql.prepare(q).all(...v),run:(q,v)=>sql.prepare(q).run(...v).changes};
  const teacher={role:"teacher",owner:"t",classes:[{id:"c"}]},student={role:"student",owner:"s",classes:teacher.classes};
  const call=b=>studio(db,teacher,b);
  await call({action:"save",kind:"question",id:"q",rev:0,content:{prompt:"۲+۳؟",answer:"۵"}});
  for(const mode of ["homework","practice","both"]){
    const content={title:"جمع",goal:"شمارش",body:"جمع دو عدد",questions:["q"],modes:[mode]};
    await call({action:"save",kind:"lesson",id:mode,rev:0,content});
    const preview=await call({action:"preview",id:mode,classId:"c"});
    assert.equal(preview.snapshot.questions[0].mode,mode);
    await call({action:"publish",id:mode,classId:"c",approved:true,signature:preview.signature});
    const release=sql.prepare("SELECT sequence FROM studio_releases WHERE lesson=?").get(mode).sequence;
    const result=await studio(db,student,{action:"teach",release});
    assert.deepEqual(result.tasks.map(t=>t.mode),mode==="both"?["practice","homework"]:[mode]);
    if(mode==="homework")await assert.rejects(studio(db,student,{action:"answer",release,mode:"practice",idx:0,answer:"۵"}),{status:400});
  }
  sql.close();
});

test("teacher placement commands use displayed ordinals and reject invalid batches",async()=>{
  const teacher={role:"teacher",owner:"t",classes:[]};
  const request={action:"place-questions",questions:["الف","ب","ج"],instruction:"سؤال اول تمرین باشه، دومی تکلیف، سومی هر دو"};
  const expected=[{position:1,mode:"practice"},{position:2,mode:"homework"},{position:3,mode:"both"}];
  assert.deepEqual((await studio({},teacher,request)).edits,expected);
  await assert.rejects(studio({},teacher,{...request,instruction:"اول تمرین، چهارم تکلیف"}),/placement-unclear/);
  await assert.rejects(studio({},teacher,{...request,instruction:"اول تمرین، اول تکلیف"}),/placement-unclear/);
  const result=await studio({},teacher,{...request,instruction:"لطفاً سؤال آخر را برای خانه بگذار"},async(kind,_,context)=>{
    assert.equal(kind,"placement");assert.deepEqual(context.questions,request.questions);
    return {edits:[{position:3,mode:"homework"}]};
  });
  assert.deepEqual(result.edits,[{position:3,mode:"homework"}]);
  await assert.rejects(studio({},{...teacher,role:"student"},request),{status:403});
});

test("generated lesson questions remain editable before atomic draft save and explicit approval",async()=>{
  const sql=new DatabaseSync(":memory:");sql.exec(require("./studio-schema.cjs").content);
  const db={all:(q,v)=>sql.prepare(q).all(...v),run:(q,v)=>sql.prepare(q).run(...v).changes,transaction(fn){
    sql.exec("BEGIN");try{const result=fn();sql.exec("COMMIT");return result;}catch(e){sql.exec("ROLLBACK");throw e;}
  }};
  const teacher={role:"teacher",owner:"t",classes:[{id:"c"}]},student={role:"student",owner:"s",classes:teacher.classes};
  const lesson={title:"جمع",goal:"شمارش",body:"دو دسته را با هم بشمار."};
  const request={action:"generate-questions",instruction:"دو تا سؤال تمرینی و یه سؤال تکلیف برای همین درس بساز",lesson};
  const result=await studio(db,teacher,request,async(kind,_,ctx)=>{
    assert.equal(kind,"question-batch");assert.equal(ctx.body,lesson.body);
    return {questions:[1,2,3].map(n=>({prompt:n+"+۱؟",answer:String(n+1)}))};
  });
  assert.deepEqual(result.questions.map(q=>q.mode),["practice","practice","homework"]);
  const additions=result.questions.map((q,i)=>({...q,id:"q"+i}));additions[0].answer="دو";
  const save={action:"save",kind:"lesson",id:"l",content:{...lesson,questions:additions.map(q=>q.id),modes:additions.map(q=>q.mode)},additions};
  await assert.rejects(studio(db,teacher,{...save,rev:1}),{status:409});
  assert.equal(db.all("SELECT * FROM studio_items",[]).length,0);
  await studio(db,teacher,{...save,rev:0});
  assert.equal((await studio(db,student,{action:"list"})).lessons.length,0);
  const preview=await studio(db,teacher,{action:"preview",classId:"c",id:"l"});
  assert.equal(preview.snapshot.questions[0].answer,"دو");
  await assert.rejects(studio(db,student,request),{status:403});
  sql.close();
});

test("question revision proposes only the target and its key without writing to the bank",async()=>{
  const teacher={role:"teacher",owner:"t",classes:[]};
  const question={prompt:"دو بسته سه‌تایی و یک مهره چند مهره می‌شود؟",answer:"۷"};
  const request={action:"revise-question",instruction:"سؤال دوم رو ساده‌تر کن",lesson:{title:"جمع",goal:"شمارش",body:"دو دسته را بشمار."},question};
  const proposal={prompt:"دو مهره و یک مهره چند مهره می‌شود؟",answer:"۳"};
  assert.deepEqual(await studio({},teacher,request,async(kind,_,context)=>{
    assert.equal(kind,"revise-question");assert.deepEqual(context.question,question);assert.equal(context.body,request.lesson.body);
    return {...proposal,mode:"homework"};
  }),{proposal});
  await assert.rejects(studio({},teacher,request,async()=>question),{status:502});
  await assert.rejects(studio({},{...teacher,role:"student"},request),{status:403});
});
