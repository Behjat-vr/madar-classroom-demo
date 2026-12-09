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
