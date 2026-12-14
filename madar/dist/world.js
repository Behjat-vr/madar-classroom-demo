"use strict";
const el = id => document.getElementById(id);
const dialog = document.querySelector("dialog");
const demo = document.body.hasAttribute("data-static-demo") ? createDemo() : null;
if (new URLSearchParams(location.search).get("from") === "student") {
  const back = document.querySelector("header a");
  back.href = demo ? "student-preview.html" : "panel.html";
  back.textContent = "بازگشت به کلاس من";
}
const fa = n => String(n).replace(/\d/g,d=>"۰۱۲۳۴۵۶۷۸۹"[d]);
const avatars = {
  "explorer-blue":"🧢 کاوشگر آبی","explorer-gold":"🤠 کاوشگر طلایی",
  "scientist-teal":"🧑‍🔬 دانشمند","astronaut-violet":"🧑‍🚀 فضانورد","artist-coral":"🧑‍🎨 هنرمند"
};
const positions = ["left top","right top","left bottom","right bottom"];
const errors = {
  "insufficient-stars":"هنوز ستاره کم داری. با حل معماها ستاره بگیر!",
  "personal-info":"شماره، ایمیل یا نشانی اینترنتی ننویس. یک اسم خیالی انتخاب کن.",
  "zone-locked":"اول به سطح این سرزمین برس.",
  "quest-closed":"این نبرد تمام شده. به نقشه برگرد.",
  "quest-already-finished":"این نبرد تمام شده. به نقشه برگرد.",
  "invalid":"پاسخ یا نام را دوباره بررسی کن.",
  "session":"با حساب دانش‌آموز وارد مدرسه شو.",
  "forbidden":"دنیای ریاضی مخصوص حساب دانش‌آموز است."
};
let state, quest, busy=false;
function node(tag,text,style){
  const n=document.createElement(tag);
  if(text!==undefined) n.textContent=text;
  if(style) n.className=style;
  return n;
}
function button(text,action,style){
  const b=node("button",text,style);
  b.type="button";
  b.onclick=action;
  return b;
}
async function api(path,data){
  if(demo) return demo(path,data);
  const response=await fetch("/api/school/world/"+path,data ? {
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)
  } : {cache:"no-store"});
  const result=await response.json();
  if(!response.ok) throw Error(response.status===401?"session":result.error);
  return result;
}
async function run(task){
  if(busy) return;
  busy=true;
  el("notice").replaceChildren();
  el("error").replaceChildren();
  try{await task();}
  catch(error){
    const box=el(dialog.open?"error":"notice");
    box.textContent=errors[error.message]||"ارتباط با مدرسه برقرار نشد. دوباره تلاش کن.";
    if(["session","forbidden"].includes(error.message)){
      const link=node("a"," ورود به مدرسه");
      link.href="panel.html";
      box.append(link);
    }else if(!state) box.append(button("تلاش دوباره",()=>run(load)));
  }finally{busy=false;}
}
function meter(label,value,max){
  const bar=node("progress");
  bar.value=value;
  bar.max=max;
  bar.setAttribute("aria-label",label);
  return bar;
}
function title(zone){
  return zone.requiredLevel===4?"دژ شکل‌ها":zone.title;
}
function map(){
  el("stats").hidden=false;
  el("map").hidden=false;
  el("battle").hidden=true;
  const p=state.profile;
  el("hero").textContent=avatars[p.avatarId]+" · 🐾 "+p.companionName;
  el("level").replaceChildren("سطح "+fa(p.level)+" · "+fa(p.xp)+" از "+fa(p.nextLevelXp)+" تجربه",meter("تجربه",p.xp,p.nextLevelXp));
  el("store").textContent="⭐ "+fa(p.stars)+" · فروشگاه ستاره‌ای";
  el("map").replaceChildren();
  state.zones.forEach((zone,i)=>{
    const resume=state.activeQuest?.zoneId===zone.id;
    const land=button("",()=>run(async()=>{
      const result=await api("quest/start",{zoneId:zone.id});
      battle(result.quest,"به شکل نگاه کن و پاسخت را بنویس.");
    }),"land");
    land.style.setProperty("--pos",positions[i]);
    land.disabled=!zone.unlocked;
    const label=zone.unlocked ? (resume?"ادامهٔ نبرد":"شروع نبرد") : "🔒 سطح "+fa(zone.requiredLevel);
    land.append(node("span",title(zone)+(zone.victories?" 🏅 "+fa(zone.victories):"")),node("small",label));
    el("map").append(land);
  });
}
async function load(){
  if(!demo && !state){
    el("mode").textContent="مدرسهٔ هوشمند";
    const res=await fetch("/api/school/dashboard",{cache:"no-store"});
    if(!res.ok) throw Error("session");
    if((await res.json()).user.role!=="student") throw Error("forbidden");
  }
  state=await api("state");
  map();
}
function popup(name){
  el("error").replaceChildren();
  el("content").replaceChildren(node("h2",name));
  if(!dialog.open) dialog.showModal();
  return el("content");
}
el("close").onclick=()=>dialog.close();
el("return").onclick=()=>run(load);
el("hero").onclick=()=>{
  const panel=popup("قهرمان و هم‌سفر من");
  const form=node("form");
  let selected=state.profile.avatarId;
  for(const [id,name] of Object.entries(avatars)){
    const option=button(name,()=>{
      selected=id;
      for(const b of form.querySelectorAll("[aria-pressed]")) b.setAttribute("aria-pressed",String(b===option));
    });
    option.setAttribute("aria-pressed",String(id===selected));
    form.append(option);
  }
  const label=node("label","نام هم‌سفر");
  const input=node("input");
  input.value=state.profile.companionName;
  input.maxLength=24;
  input.required=true;
  label.append(input);
  form.append(label,node("button","ذخیره","primary"));
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      await api("avatar",{avatarId:selected,companionName:input.value.trim()});
      await load();
      dialog.close();
    });
  };
  panel.append(form);
};
function shop(){
  const panel=popup("فروشگاه · "+fa(state.profile.stars)+" ستاره");
  state.shop.forEach((item,i)=>{
    const row=node("div",undefined,"row");
    const buy=button(item.owned?"در مجموعهٔ تو":fa(item.costStars)+" ⭐",()=>run(async()=>{
      await api("shop/unlock",{itemId:item.id});
      await load();
      if(dialog.open) shop();
    }));
    buy.disabled=item.owned;
    row.append(node("span",["🎩","🧣","🦉","🪄","👑"][i]+" "+item.title),buy);
    panel.append(row);
  });
}
el("store").onclick=shop;
function visual(v){
  const area=el("visual");
  area.replaceChildren();
  area.dataset.type=v.type;
  const feedback=node("div");
  feedback.setAttribute("role","status");
  function row(){
    const line=node("div",undefined,"row");
    area.append(line);
    return line;
  }
  function count(line,n,lit,symbol){
    for(let i=0;i<n;i++){
      const part=button(symbol,()=>{
        part.classList.toggle("marked");
        feedback.textContent="تعداد انتخاب‌شده در این ردیف: "+fa(line.querySelectorAll(".marked").length);
      },i<lit?"lit":"");
      part.setAttribute("aria-label","بخش "+fa(i+1)+(i<lit?" آبی":""));
      line.append(part);
    }
  }
  switch(v.type){
    case "place-value":{
      const line=row();
      [...String(v.number)].forEach((digit,i)=>{
        const place=["صدگان","دهگان","یکان"][i];
        line.append(button(fa(digit),()=>feedback.textContent=place+" · "+fa(digit),place===v.highlight?"lit":""));
      });
      break;
    }
    case "number-line":{
      let step=0;
      const slider=node("input");
      slider.type="range";
      slider.min=0;
      slider.max=Math.abs(v.delta);
      slider.value=0;
      slider.setAttribute("aria-label","تعداد پرش");
      function jump(n){
        step=Math.max(0,Math.min(Number(slider.max),n));
        slider.value=step;
        feedback.textContent=fa(step)+" پرش · عدد "+fa(v.start+Math.sign(v.delta)*step);
      }
      slider.oninput=()=>jump(Number(slider.value));
      row().append(button("−",()=>jump(step-1)),slider,button("+",()=>jump(step+1)));
      jump(0);
      break;
    }
    case "array-grid":
      for(let i=0;i<v.rows;i++) count(row(),v.cols,0,"⭐");
      break;
    case "equal-share":{
      let left=v.total;
      const friends=row();
      const piles=Array.from({length:v.groups},()=>node("b","۰"));
      friends.append(...piles);
      const distribute=button("یک دور پخش کن",()=>{
        left-=v.groups;
        piles.forEach(p=>p.textContent=fa(Number((v.total-left)/v.groups)));
        feedback.textContent=fa(left)+" گوهر مانده";
        distribute.disabled=left<v.groups;
      });
      area.append(distribute);
      feedback.textContent=fa(left)+" گوهر مانده";
      break;
    }
    case "polygon":{
      let sum=0;
      const shape=node("div");
      shape.style.cssText="direction:ltr;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;max-width:360px;margin:auto";
      const face=node("div");
      face.style.cssText="background:#72ddf7;border:3px solid #5335ac;aspect-ratio:"+v.width+"/"+v.height+";max-height:200px;margin:auto;width:100%";
      const sides=[v.width,v.height,v.height,v.width];
      const buttons=sides.map(length=>button(fa(length),event=>{
        sum+=event.currentTarget.classList.toggle("marked")?length:-length;
        feedback.textContent="طول ضلع‌های انتخاب‌شده: "+fa(sum);
      }));
      shape.append(node("i"),buttons[0],node("i"),buttons[1],face,buttons[2],node("i"),buttons[3]);
      area.append(shape);
      break;
    }
    default:{
      const values=v.type==="fraction-bar"?[v.lit]:v.type==="fraction-add"?[v.a,v.b]:[v.left,v.right];
      for(const value of values){
        const bar=row();
        bar.classList.add("bar");
        count(bar,v.total||v.denom,value,"");
      }
      feedback.textContent="کسر را مثل ۱/۲ بنویس.";
    }
  }
  area.append(feedback);
}
function battle(q,message){
  quest=q;
  el("map").hidden=el("stats").hidden=true;
  el("battle").hidden=false;
  const index=state.zones.findIndex(z=>z.id===q.zoneId);
  el("arena").style.setProperty("--pos",positions[index]);
  el("monster").textContent=["👹","🧌","🐲","🗿"][index]+" "+q.encounterName;
  el("life").replaceChildren("جان غول "+fa(q.bossHp)+" از "+fa(q.maxBossHp),meter("جان غول",q.bossHp,q.maxBossHp));
  el("shield").textContent="سپر تو "+ "🛡️".repeat(q.playerShields);
  el("prompt").textContent=q.prompt;
  el("bubble").textContent=message;
  el("answer").value="";
  visual(q.visual);
}
el("hint").onclick=()=>run(async()=>{
  const result=await api("quest/hint",{questId:quest.questId});
  el("bubble").textContent=result.hint;
});
el("spell").onsubmit=event=>{
  event.preventDefault();
  const answer=el("answer").value.trim();
  if(!answer) return;
  run(async()=>{
    const result=await api("quest/cast",{questId:quest.questId,answer});
    if(result.victory){
      const reward=result.rewards;
      const zone=state.zones.find(z=>z.rewardBadge===reward.badge);
      const panel=popup("🎉 پیروز شدی!");
      panel.append(node("h2","🏅 نشان "+title(zone),"hit"),node("p",fa(reward.xp)+" تجربه و "+fa(reward.stars)+" ستاره"),
        node("p","سطح "+fa(reward.newLevel)),button("برگشت به نقشه",()=>dialog.close(),"primary"));
      await load();
      return;
    }
    if(result.hit){
      battle(result.quest,result.battleMessageFa);
    }else{
      quest=result.quest;
      el("shield").textContent="سپر تو "+ "🛡️".repeat(quest.playerShields);
      el("bubble").textContent=result.tutorHint;
      el("answer").select();
    }
    const target=el(result.hit?"monster":"bubble");
    target.classList.remove("hit");
    requestAnimationFrame(()=>requestAnimationFrame(()=>target.classList.add("hit")));
  });
};
run(load);
