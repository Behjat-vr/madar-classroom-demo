"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawn}=require("node:child_process");
test("fallback selection follows the catalog price and serves a local hint when no free provider answers",async()=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),"slvr-failover-"));
 const port=await new Promise(ok=>{const s=http.createServer();s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>ok(p));});});
 const file=path.join(folder,"fixture.cjs"),price=path.join(folder,"price.json");
 fs.writeFileSync(file,`const fs=require("node:fs");global.fetch=async (url,options)=>{
 const cost=JSON.parse(fs.readFileSync(process.env.TEST_PRICE,"utf8"));
 if(String(url).endsWith("/models"))return Response.json({data:[{id:"manageit/qwen-backup",protocols:["chat"],pricing:{usd:{input:"0",output:cost}}}]});
 if(JSON.parse(options.body).model==="manageit/qwen-backup")return Response.json({choices:[{message:{content:JSON.stringify({move:"hint",text:"اول تکه‌ها را بشمار."})}}]});
 return new Response("",{status:503});};`);
 const o="http://127.0.0.1:"+port;
 const child=spawn(process.execPath,["--require",file,"madar/server.cjs"],{env:{...process.env,MADAR_PORT:String(port),MADAR_DATA_DIR:folder,TEST_PRICE:price,OPENAI_MODEL:"primary",OPENAI_BASE_URL:"https://ai.manageit.dev/api/v1",OPENAI_API_KEY:"test",MADAR_FREE_QWEN_BACKUP:"manageit/qwen-backup"},stdio:["ignore","pipe","inherit"]});
 try{
  await new Promise((ok,no)=>{child.stdout.once("data",ok);child.once("exit",()=>no(Error("server exited")));});
  for(const [cost,source] of [["0","model"],["0.04","lesson-card"],[null,"lesson-card"]]){
    fs.writeFileSync(price,JSON.stringify(cost));
    const r=await fetch(o+"/api/tutor/ask",{method:"POST",headers:{Origin:o,"Content-Type":"application/json"},body:JSON.stringify({text:"چرا مخرج صفر نیست؟",phase:"lesson",skill:0})});
    assert.equal(r.status,200);const data=await r.json();assert.equal(data.source,source);
    if(source==="model")assert.equal(data.model,"manageit/qwen-backup");
  }
 }finally{child.kill();}
});
