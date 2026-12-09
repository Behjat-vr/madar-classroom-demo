"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {spawn} = require("node:child_process");
const engine = require("./dist/tutor-engine.js");

test("the conversation receives the current board and six full Persian exchanges", async t => {
  const requests = [];
  const upstream = http.createServer(async (req,res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push(JSON.parse(Buffer.concat(chunks).toString()));
    res.setHeader("Content-Type","application/json");
    res.end(JSON.stringify({choices:[{message:{content:"همهٔ تکه‌های نوار را بشمار."}}]}));
  });
  upstream.listen(0,"127.0.0.1");
  await once(upstream,"listening");
  t.after(() => upstream.close());

  const reserved = http.createServer().listen(0,"127.0.0.1");
  await once(reserved,"listening");
  const port = reserved.address().port;
  await new Promise(resolve => reserved.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(),"slvr-lab-"));
  const child = spawn(process.execPath,[path.join(__dirname,"server.cjs")],{
    env:{...process.env,MADAR_PORT:String(port),MADAR_DATA_DIR:dataDir,OPENAI_MODEL:"test",
      OPENAI_BASE_URL:"http://127.0.0.1:" + upstream.address().port,OPENAI_API_KEY:"test",CODESPACES:"false"},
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
  await Promise.race([once(child.stdout,"data"),once(child,"exit").then(() => { throw Error("Tutor exited before listening"); })]);
  function ask(body) {
    return fetch(origin + "/api/tutor/conversation",{method:"POST",
      headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
  }
  const text = "چه چیزهایی را باید بشمارم؟";
  const history = Array.from({length:6},() => [
    {role:"user",text:"چرا ".repeat(110)}, {role:"assistant",text:"قسمت ".repeat(250)}
  ]).flat();
  for (const skill of [0,1,2]) {
    const response = await ask({text,history,practice:{skill,round:4}});
    assert.equal(response.status,200);
    assert.equal((await response.json()).source,"model");
    const sent = requests.at(-1).messages;
    const board = engine.question(engine.labState("practice",skill,4));
    assert(sent[0].content.includes(engine.describeQuestion(board)));
    assert(!sent[0].content.includes(board.explain));
    assert.deepEqual(sent.slice(1,-1),history.map(turn => ({role:turn.role,content:turn.text.trim()})));
    assert.equal(sent.at(-1).content,text);
  }
  assert.equal((await ask({text,practice:{skill:3,round:4}})).status,400);
  assert.equal(requests.length,3);
  assert.equal((await ask({text})).status,200);
  assert(!requests.at(-1).messages[0].content.includes("تمرین فعلی روی تخته"));
});
