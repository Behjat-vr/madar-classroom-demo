import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.mjs";

const origin = "https://behjat-vr.github.io";
function ask(body,env,requestOrigin = origin) {
  return worker.fetch(new Request("https://worker.example/api/tutor/conversation",{
    method:"POST",headers:{Origin:requestOrigin,"Content-Type":"application/json"},body:JSON.stringify(body)
  }),env);
}

test("public lab checks the request before inference",async () => {
  for (const [body,expected] of [
    [{text:"الف".repeat(50000)},400],
    [{text:"سؤال",practice:{skill:12,round:0}},400],
    [{text:"شماره‌ام ۰۹۱۲۱۲۳۴۵۶۷ است"},422]
  ]) assert.equal((await ask(body,{})).status,expected);
  assert.equal((await ask({text:"سلام"},{},"https://other.example")).status,403);
  const limited = await ask({text:"سلام"},{CHAT_LIMIT:{limit:async () => ({success:false})}});
  assert.equal(limited.status,429);
  assert.equal((await limited.json()).retryIn,60);
});

test("the public conversation passes board and history to Qwen and handles free quota exhaustion",async () => {
  const body = {text:"چرا سفیدها هم حساب می‌شوند؟",practice:{skill:0,round:0},
    history:[{role:"user",text:"دارم نوار می‌کشم."}]};
  const env = {CHAT_LIMIT:{limit:async () => ({success:true})}, AI:{run:async (model,{messages}) => {
    assert.match(model,/^@cf\/qwen\//);
    assert.match(messages[0].content,/۷/);
    assert.equal(messages[1].content,body.history[0].text);
    assert.equal(messages.at(-1).content,body.text);
    return {choices:[{message:{content:"همهٔ تکه‌ها را بشمار."}}]};
  }}};
  const result = await ask(body,env);
  assert.equal(result.headers.get("Access-Control-Allow-Origin"),origin);
  assert.equal((await result.json()).reply.text,"همهٔ تکه‌ها را بشمار.");
  env.AI.run = async () => { throw Object.assign(Error("limit"),{code:3036}); };
  const exhausted = await ask(body,env);
  assert.equal(exhausted.status,429);
  assert.equal((await exhausted.json()).error,"daily-quota");
});

test("activity-aware clients get actionable homework and explanations keep their normal format",async () => {
  const env = {CHAT_LIMIT:{limit:async () => ({success:true})}, AI:{run:async () => ({
    choices:[{message:{content:"@homework 2"}}]
  })}};
  const body = {text:"برای خانه از جمع کسرها تکلیف بده",activities:true};
  const data = await (await ask(body,env)).json();
  assert.deepEqual(data.reply.activity,{kind:"homework",skill:2});
  assert(!data.reply.text.includes("@"));
  env.AI.run = async () => ({response:"مخرج تعداد همهٔ قسمت‌هاست."});
  assert.deepEqual((await (await ask(body,env)).json()).reply,{text:"مخرج تعداد همهٔ قسمت‌هاست."});
});

test("public studio Durable Object runs prepare-pack and publish-pack and forwards structured errors",async () => {
  const {DatabaseSync} = await import("node:sqlite");
  const {LessonStudio} = await import("./studio.mjs");
  const sqlite = new DatabaseSync(":memory:");
  const ctx = {
    storage:{
      sql:{
        exec(query,...params) {
          if (!params.length && /CREATE TABLE|CREATE VIEW|CREATE INDEX/i.test(query)) {
            sqlite.exec(query);
            return {toArray:() => [],rowsWritten:0};
          }
          const stmt = sqlite.prepare(query);
          if (/^\s*SELECT\b/i.test(query)) return {toArray:() => stmt.all(...params),rowsWritten:0};
          const res = stmt.run(...params);
          return {toArray:() => [],rowsWritten:res.changes};
        }
      },
      transactionSync(fn) {
        sqlite.exec("BEGIN");
        try { const r = fn(); sqlite.exec("COMMIT"); return r; }
        catch (e) { sqlite.exec("ROLLBACK"); throw e; }
      }
    }
  };
  const doInstance = new LessonStudio(ctx,{CHAT_LIMIT:{limit:async () => ({success:true})}});
  const workspace = "11111111-1111-4111-8111-111111111111";
  const callDO = (b,token = "") => doInstance.fetch(new Request("https://studio.internal/",{
    method:"POST",
    body:JSON.stringify({b,token,workspace,ip:"127.0.0.1"})
  }));

  const created = await (await callDO({action:"create-workspace",name:"کلاس عمومی"})).json();
  const teacherToken = created.secret;
  const list0 = await (await callDO({action:"list"},teacherToken)).json();
  const classId = list0.classes[0].id;

  await callDO({action:"save",kind:"question",id:"q1",rev:0,content:{prompt:"۲+۱؟",answer:"۳"}},teacherToken);
  await callDO({action:"save",kind:"question",id:"q2",rev:0,content:{prompt:"۲+۲؟",answer:"۴"}},teacherToken);
  await callDO({action:"save",kind:"question",id:"q3",rev:0,content:{prompt:"۲+۳؟",answer:"۵"}},teacherToken);
  await callDO({action:"save",kind:"lesson",id:"l1",rev:0,content:{
    title:"جمع",goal:"جمع ساده",body:"شمارش روی هم",questions:["q1","q2","q3"],modes:["practice","both","homework"]
  }},teacherToken);
  const prev = await (await callDO({action:"preview",id:"l1",classId},teacherToken)).json();
  await callDO({action:"publish",id:"l1",classId,approved:true,signature:prev.signature},teacherToken);

  const shortRes = await callDO({action:"prepare-pack",practiceCount:3,homeworkCount:1},teacherToken);
  assert.equal(shortRes.status,422);
  const shortBody = await shortRes.json();
  assert.equal(shortBody.error,"insufficient-questions");
  assert.equal(shortBody.shortfall.practice,1);

  const draft = await (await callDO({action:"prepare-pack",instruction:"برای همین درس دو تمرین و یک تکلیف آماده کن"},teacherToken)).json();
  assert.equal(draft.status,"draft");
  const pub = await (await callDO({action:"publish-pack",packId:draft.packId,approved:true,signature:draft.signature},teacherToken)).json();
  assert.equal(pub.status,"published");

  const member = await (await callDO({action:"add-member",classId,name:"سارا"},teacherToken)).json();
  const studentList = await (await callDO({action:"list"},member.student)).json();
  assert.equal(studentList.packs.length,1);
  assert.equal(studentList.packs[0].homework[0].answer,undefined);

  // بررسی list-tools و call-tool روی Cloudflare Worker Durable Object
  const sToolList = await (await callDO({action:"list-tools"},member.student)).json();
  assert.equal(sToolList.role,"student");
  assert.ok(sToolList.tools.some(t => t.name === "teach_approved_lesson"));

  const taught = await (await callDO({action:"call-tool",tool:"teach_approved_lesson",args:{packId:draft.packId}},member.student)).json();
  assert.equal(taught.source,"approved-lesson");
  assert.equal(taught.tasks.length,3);

  const submitted = await (await callDO({action:"call-tool",tool:"submit_student_answer",args:{packId:draft.packId,mode:"practice",idx:0,answer:"۳"}},member.student)).json();
  assert.equal(submitted.current.score,20);

  const pReport = await (await callDO({action:"call-tool",tool:"get_progress_report",args:{}},member.parent)).json();
  assert.equal(pReport.results.length,1);
  assert.equal(pReport.summary.averageScore,20);

  // بررسی ابزارهای تربیتی روی Durable Object (داربست، تشویق، توصیهٔ خانگی و دفترچهٔ تربیتی)
  const studentId = pReport.results[0].learner;
  const scaffold = await (await callDO({action:"call-tool",tool:"scaffold_student_step",args:{release:1,mode:"practice",idx:1,rung:1}},member.student)).json();
  assert.equal(scaffold.rung,1);
  assert.equal(scaffold.suggestAdultHelp,false);

  const praised = await (await callDO({action:"call-tool",tool:"record_pedagogical_praise",args:{classId,learner:studentId,trait:"persistence",message:"پشتکار عالی در تمرین‌ها!"}},teacherToken)).json();
  assert.equal(praised.kind,"praise");

  const homeTip = await (await callDO({action:"call-tool",tool:"share_family_guidance",args:{classId,learner:studentId,topic:"جمع",activity:"امشب دو سؤال جمع با اشیای واقعی در خانه بازی کنید."}},teacherToken)).json();
  assert.equal(homeTip.kind,"family-tip");

  const sJournal = await (await callDO({action:"call-tool",tool:"get_pedagogical_journal",args:{}},member.student)).json();
  assert.ok(sJournal.notes.some(n => n.kind === "praise"));
  assert.ok(!sJournal.notes.some(n => n.kind === "family-tip"));

  const pJournal = await (await callDO({action:"call-tool",tool:"get_pedagogical_journal",args:{}},member.parent)).json();
  assert.ok(pJournal.notes.some(n => n.kind === "family-tip"));

  // بررسی کارتابل معلم، بستن ارجاع و پروفایل تسلط روی Durable Object
  const esc = await (await callDO({action:"call-tool",tool:"escalate_to_human",args:{category:"stuck-learning",release:1}},member.student)).json();
  assert.ok(esc.escalationId);
  const tQueue = await (await callDO({action:"call-tool",tool:"get_teacher_action_queue",args:{classId}},teacherToken)).json();
  assert.equal(tQueue.summary.openEscalationCount,1);
  const resolved = await (await callDO({action:"call-tool",tool:"resolve_escalation",args:{escalationId:esc.escalationId,resolutionNote:"حل شد"}},teacherToken)).json();
  assert.equal(resolved.status,"resolved");
  const mastery = await (await callDO({action:"call-tool",tool:"get_student_mastery_profile",args:{}},member.student)).json();
  assert.equal(mastery.overallMastery,100);

  // بررسی هارنس نسخه ۲ روی Durable Object (قالب OpenAI JSON Schema و تله‌متری)
  const openAiList = await (await callDO({action:"list-tools",format:"openai"},teacherToken)).json();
  assert.equal(openAiList.tools[0].type,"function");
  const doTelemetry = await (await callDO({action:"telemetry",limit:50},teacherToken)).json();
  assert.ok(doTelemetry.totalCalls >= 5);

  // بررسی مسیر /api/tutor/conversation روی Worker با توکن معلم (اجرای ابزار بدون مصرف سهمیهٔ AI)
  let aiCalled = false;
  const workerEnv = {
    CHAT_LIMIT:{limit:async () => ({success:true})},
    AI:{run:async () => { aiCalled = true; return {response:"نباید صدا زده شود"}; }},
    STUDIO:{idFromName:() => "stub",get:() => ({fetch:(u,init) => doInstance.fetch(new Request(u,init))})}
  };
  const convRes = await worker.fetch(new Request("https://worker.example/api/tutor/conversation",{
    method:"POST",
    headers:{Origin:origin,"Content-Type":"application/json",Authorization:"Bearer " + teacherToken},
    body:JSON.stringify({text:"برای همین درس، از سؤال‌های تأییدشده‌اش دو تمرین و یک تکلیف آماده کن."})
  }),workerEnv);
  assert.equal(convRes.status,200);
  const convBody = await convRes.json();
  assert.equal(convBody.source,"agent-tool");
  assert.equal(convBody.toolResult.ok,true);
  assert.equal(convBody.toolResult.data.deduplicated,true);
  assert.equal(aiCalled,false);
  sqlite.close();
});
