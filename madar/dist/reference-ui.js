"use strict";
(() => {
  const el=id=>document.getElementById(id);
  const localKey="slvr.reference.v1";
  let guest=referenceLesson.initial(), account=false, busy=false, pending=null;
  try {
    const saved=JSON.parse(localStorage.getItem(localKey));
    if(saved?.version===referenceLesson.version && Array.isArray(saved.trace)) {referenceLesson.view(saved);guest=saved;}
  } catch { /* Start a fresh guest lesson if storage is unavailable. */ }
  let view=referenceLesson.view(guest);
  const names={answer:"پاسخ",hint:"سرنخ",example:"مثال",next:"شروع سنجش",retain:"شروع یادداری",refer:"درخواست مرور",review:"تمرین جبرانی"};
  const fa=n=>n.toLocaleString("fa-IR");
  function draw() {
    el("phase").textContent=view.phase;
    el("reply").textContent=view.message;
    el("expression").textContent=view.expression.join(" ");
    el("strips").replaceChildren(...view.bars.map(({count,lit})=>{
      const strip=document.createElement("div");strip.className="sample-bar";
      strip.setAttribute("role","img");strip.setAttribute("aria-label",lit+" قسمت رنگی از "+count);
      for(let i=0;i<count;i++){const cell=document.createElement("i");if(i<lit)cell.className="lit";strip.append(cell);}
      return strip;
    }));
    if(view.exampleLine){
      const {divisions,point}=view.exampleLine;
      const line=document.createElement("div");line.className="number-line";line.dir="ltr";
      line.setAttribute("role","img");line.setAttribute("aria-label","خط اعداد از صفر تا یک با علامت روی سه هشتم");
      for(let i=0;i<=divisions;i++){
        const tick=document.createElement("span");
        tick.textContent=i===0?"۰":i===divisions?"۱":i===point?fa(point)+"/"+fa(divisions):"";
        if(i===point)tick.className="marked";line.append(tick);
      }
      const label=document.createElement("small");label.textContent="خط اعدادِ مثال استاد رضایی";el("strips").append(label,line);
    }
    el("answer-form").hidden=!view.tools.includes("answer");
    el("answer-form").querySelector("button").disabled=busy;
    const visible=view.tools.filter(t=>t!=="answer" && (t!=="refer" || account));
    if(account && visible.includes("hint"))visible.push("coach");
    el("commands").replaceChildren(...visible.map(tool=>{
      const b=document.createElement("button");b.type="button";b.textContent=tool==="coach"?"استاد رضایی راهنما را انتخاب کند":referenceLesson.tools[tool];b.disabled=busy;b.onclick=()=>send(tool);return b;
    }));
    el("trace").replaceChildren(...view.trace.map(e=>{
      const item=document.createElement("li");item.textContent=[names[e.tool],e.answer,e.outcome,e.source,Number.isFinite(e.latency)?(e.latency/1000).toFixed(1)+" ثانیه":""].filter(Boolean).join(" · ");return item;
    }));
    if(!view.trace.length){const item=document.createElement("li");item.textContent="با اولین پاسخ یا درخواست راهنما شروع می‌شود.";el("trace").append(item);}
    el("due").textContent=view.due && view.stage==="finished" ? "موعد یادداری: "+new Intl.DateTimeFormat("fa-IR",{dateStyle:"long",timeStyle:"short"}).format(view.due) : "";
  }
  const game=new GameLesson();
  const remote=body=>body?game.turn(body):game.resume();
  async function send(tool) {
    if(busy)return;
    const value=tool==="answer" ? el("answer").value : undefined;
    busy=true;draw();el("notice").textContent="";
    try {
      if(account) {
        if(!pending || pending.tool!==tool || pending.value!==value)pending={id:crypto.randomUUID(),revision:view.revision,tool,value};
        view=await remote(pending);pending=null;
      } else {
        guest=referenceLesson.act(guest,{tool,value});
        view=referenceLesson.view(guest);
        try{localStorage.setItem(localKey,JSON.stringify(guest));}catch{el("notice").textContent="مرورگر اجازه‌ی ذخیره نداد؛ تمرین در این صفحه ادامه دارد.";}
      }
      el("answer").value="";
    }catch(e){
      if(account && e.status===409){
        try{view=await remote();pending=null;el("notice").textContent="وضعیت تازه‌ی حساب بازیابی شد.";}
        catch{el("notice").textContent="اتصال برقرار نشد؛ برای بازیابی جلسه دوباره تلاش کن.";}
      }
      else el("notice").textContent=e.status===422 ? "یک کسر کامل بنویس؛ صورت و مخرج را با خط کسر از هم جدا کن." : "درخواست ثبت نشد. دوباره تلاش کن یا وارد حساب مدرسه شو.";
    }finally{busy=false;draw();}
  }
  el("answer-form").onsubmit=e=>{e.preventDefault();send("answer");};
  async function connect(){
    try{const saved=await remote();view=saved;account=true;el("connect").hidden=true;el("storage").textContent="جلسه‌ی ذخیره‌شده در حساب مدرسه";el("answer").value="";draw();}
    catch{el("notice").textContent="برای ذخیره‌ی میان‌دستگاهی، اول با حساب دانش‌آموز وارد پنل مدرسه شو.";}
  }
  el("connect").onclick=connect;
  if(!location.hostname.endsWith(".github.io") && /^https?:$/.test(location.protocol)) el("connect").hidden=false;
  window.addEventListener("focus",async()=>{if(busy)return;if(account){try{view=await remote();}catch{return;}}else view=referenceLesson.view(guest);draw();});
  draw();
})();
