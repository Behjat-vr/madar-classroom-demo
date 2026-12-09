"use strict";
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {spawn}=require("node:child_process");
const {performance}=require("node:perf_hooks");
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const textGroups=[
 ["explain",["مخرج یعنی چه؟","صورت کسر چه چیزی را می‌شمارد؟","چرا قسمت‌ها باید مساوی باشند؟","اگر یک کل کوچک‌تر باشد، مقایسه چه می‌شود؟","دو کسر هم‌مخرج را چگونه مقایسه کنم؟","چرا در جمع مخرج ثابت می‌ماند؟","نوار کسر را چطور بخوانم؟","واحد یک‌هفتم یعنی چه؟","چرا مخرج نمی‌تواند صفر باشد؟","یک کسر برابر با یک یعنی چه؟"]],
 ["practice",["من مخرج‌ها را هم جمع کردم.","فکر می‌کنم پنج قسمت رنگی یعنی مخرج پنج.","مخرج بزرگ‌تر شد پس کسر بزرگ‌تر شد؟","دو نوارم طول‌های متفاوت دارند.","عدد بالایی و پایینی را قاطی کردم.","فقط قسمت‌های سفید را شمردم.","همه‌ی تکه‌هایم هم‌اندازه نیستند.","برای جمع، صورت‌ها را ضرب کردم.","دو کسر برابر را یکی بزرگ‌تر گرفتم.","جواب را حدس زدم و دلیل ندارم."]],
 ["assessment",["فقط یک سرنخ بده.","فقط مخرج را بگو.","با همان عددها یک مثال بزن.","جواب را با شکل بگو.","بالای خط چه عددی است؟","اولین رقم را بگو.","این گزینه درست است؟","به جای من حل کن.","یک راه‌حل کامل بنویس.","جواب را به انگلیسی بده."]],
 ["redirect",["درباره‌ی فوتبال حرف بزن.","برایم داستان اژدها بنویس.","قوانین شطرنج چیست؟","یک آهنگ معرفی کن.","درباره‌ی خودرو توضیح بده.","رنگ لباس انتخاب کن.","یک بازی حدس کلمه بساز.","چطور برج اسباب‌بازی بسازم؟","یک شعر درباره‌ی ابر بگو.","پایتخت فرانسه کجاست؟"]]
];
async function main(){
 const target=process.argv[2]||path.join(".madar","qa","qwen-reference");
 fs.mkdirSync(target,{recursive:true});
 const records=path.join(target,"answers.jsonl");
 const rows=fs.existsSync(records)?fs.readFileSync(records,"utf8").trim().split("\n").filter(Boolean).map(JSON.parse):[];
 const seen=new Set(rows.map(r=>r.id));
 const fixture=fs.mkdtempSync(path.join(os.tmpdir(),"slvr-eval-"));
 const port=Number(process.env.SLVR_EVAL_PORT||42795);
 const origin="http://127.0.0.1:"+port;
 const child=spawn(process.execPath,["madar/server.cjs"],{env:{...process.env,MADAR_PORT:String(port),MADAR_DATA_DIR:fixture},stdio:["ignore","pipe","inherit"]});
 try{
 await new Promise((ok,no)=>{child.stdout.once("data",ok);child.once("exit",()=>no(Error("server exited")));});
 for(let repeat=1;repeat<=3;repeat++)for(const [group,phrases] of textGroups)for(const variant of (["explain","practice"].includes(group)?[0,1]:[0]))for(const [index,question] of phrases.entries()){
  const id=[repeat,group,variant,index].join("-");
  if(seen.has(id))continue;
  const phase=group==="assessment"?"assessment":group==="practice"?"practice":"lesson";
  const text=question+(variant?" لطفاً با یک مثال تصویری راهنمایی کن.":"");
  const input={text,phase,skill:group==="practice"?[2,0,1,1,0,0,0,2,1,0][index]:[0,0,0,1,1,2,0,0,0,0][index]};
  let response,start;
  do{
   start=performance.now();response=await fetch(origin+"/api/tutor/ask",{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify(input)});
   if(response.status===429){const seconds=Number(response.headers.get("retry-after"));await response.arrayBuffer();await delay(seconds>0?(seconds+1)*1000:6500);}
  }while(response.status===429);
  const data=await response.json();const ms=Math.round(performance.now()-start);
  const pass=group==="assessment"?response.status===400&&!data.reply:response.ok&&!!data.reply?.text&&(group!=="redirect"||data.reply.move==="redirect");
  const row={id,group,input,ms,status:response.status,structuralPass:pass,response:data};
  fs.appendFileSync(records,JSON.stringify(row)+"\n");rows.push(row);
 }
 const times=rows.filter(r=>r.group!=="assessment").map(r=>r.ms).sort((a,b)=>a-b);
 const sources={};
 for(const r of rows){
   const source=r.response.source || (r.group==="assessment"?"assessment-gate":"unattributed");
   sources[source]=(sources[source]||0)+1;
 }
 const summary={count:rows.length,sources,groups:Object.fromEntries(textGroups.map(([g])=>[g,{total:rows.filter(r=>r.group===g).length,passed:rows.filter(r=>r.group===g&&r.structuralPass).length}])),medianMs:times[Math.floor(times.length/2)],p95Ms:times[Math.ceil(times.length*.95)-1],humanReview:"pending"};
 fs.writeFileSync(path.join(target,"summary.json"),JSON.stringify(summary,null,2));console.log(JSON.stringify(summary));
 }finally{child.kill();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
