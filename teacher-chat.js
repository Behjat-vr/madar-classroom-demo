"use strict";
(() => {
  const section=document.querySelector("[data-conversation]");
  if(!section)return;
  const practice=document.getElementById(section.dataset.conversation);
  const title=document.createElement("h2"); title.textContent="با ژلی حرف بزن";
  const switcher=document.createElement("div");switcher.className="talk-modes";
  const makeButton=(label)=>{const b=document.createElement("button");b.type="button";b.textContent=label;return b;};
  const talk=makeButton("گفت‌وگو با ژلی"), train=makeButton("تمرین و سنجش");
  switcher.append(talk,train);
  const card=document.createElement("div");card.className="talk-card";
  const log=document.createElement("div");log.className="talk-log";log.setAttribute("role","log");log.setAttribute("aria-label","گفت‌وگوی این جلسه");
  const form=document.createElement("form");
  const field=document.createElement("textarea");field.rows=2;field.maxLength=480;field.required=true;field.id="teacher-question";field.placeholder="از کجا شروع کنیم؟";
  const label=document.createElement("label");label.htmlFor=field.id;label.textContent="حرف تو";
  const send=makeButton("بفرست ←");send.type="submit";
  const status=document.createElement("small");status.setAttribute("role","status");
  const note=document.createElement("small");note.textContent="پیام و شش رفت‌وبرگشت اخیر برای مدل فرستاده می‌شود. نام، شماره و نشانی را ننویس.";
  form.append(label,field,send,status,note);card.append(log,form);
  section.append(title,switcher,card);
  let history=[],pending=false,ready=false,controller=null,independent=false;
  function message(who,text){
    const row=document.createElement("div");row.className="talk-row "+who;
    const name=document.createElement("strong");name.textContent=who==="user"?"تو":"ژلی";
    const p=document.createElement("p");p.textContent=text;row.append(name,p);log.append(row);log.scrollTop=log.scrollHeight;
  }
  message("assistant","سلام، من ژلی‌ام. امروز توی ریاضی به چی فکر می‌کردی؟ می‌تونی خودِ مسئله رو بگی یا بگی کجاش برات عجیب بود.");
  function controls(){send.disabled=pending||!ready||independent;field.readOnly=pending||!ready||independent;}
  function mode(chat){
    if(chat&&independent)return;
    if(!chat)controller?.abort();
    card.hidden=!chat;practice.hidden=chat;
    talk.setAttribute("aria-pressed",String(chat));train.setAttribute("aria-pressed",String(!chat));
  }
  section.addEventListener("teacher-exam",e=>{
    independent=e.detail;talk.disabled=independent;
    if(independent)mode(false);
    controls();
  });
  talk.onclick=()=>mode(true);train.onclick=()=>mode(false);
  const isStatic=document.body.hasAttribute("data-static-demo")||location.hostname.endsWith(".github.io")||location.protocol==="file:";
  mode(!isStatic);controls();
  async function connect(){
    try{if(isStatic)throw Error();const r=await fetch("/api/tutor/status",{cache:"no-store",signal:AbortSignal.timeout(4500)});ready=r.ok&&(await r.json()).configured===true;}catch{ready=false;}
    status.textContent=ready?"":isStatic?"گفت‌وگوی زنده در نسخه‌ی سروری مدرسه در دسترس است. در این دمو می‌توانی تمرین و سنجش را باز کنی.":"اتصال مدل برقرار نیست؛ متن تو در همین صفحه می‌ماند.";
    controls();
  }
  form.onsubmit=async e=>{
    e.preventDefault();const text=field.value.trim();if(!text||pending||!ready||independent)return;
    pending=true;controls();status.textContent="ژلی دارد به حرفت فکر می‌کند…";
    controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),23000);
    try{
      const r=await fetch("/api/tutor/conversation",{method:"POST",headers:{"Content-Type":"application/json"},signal:controller.signal,body:JSON.stringify({text,history})});
      const data=await r.json();
      if(!r.ok||!data.reply?.text){
        status.textContent=data.error==="personal-info"?"اطلاعات تماس را بردار و دوباره بفرست.":data.error==="independent-assessment"?"ابتدا سنجش مستقل کارگاه را تمام کن.":data.retryIn?"مدل مشغول است. "+data.retryIn.toLocaleString("fa")+" ثانیه‌ی دیگر دوباره بفرست.":"مدل پاسخ نداد. پیامت اینجاست تا دوباره بفرستی.";
        return;
      }
      if(controller.signal.aborted)return;
      history=[...history,{role:"user",text},{role:"assistant",text:data.reply.text}].slice(-12);
      message("user",text);message("assistant",data.reply.text);field.value="";status.textContent="";
    }catch{status.textContent="گفت‌وگو قطع شد. پیامت برای تلاش دوباره حفظ شده است.";}
    finally{clearTimeout(timeout);controller=null;pending=false;controls();if(!card.hidden)field.focus({preventScroll:true});}
  };
  field.onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}};
  window.addEventListener("online",connect);
  connect();
})();
