"use strict";
function createDemo(){
  const questions = [
    ["رقم دهگان ۳۴۷ چیست؟",{type:"place-value",number:347,highlight:"دهگان"},"4","از سمت راست، دومین رقم کدام است؟"],
    ["از ۱۴ هشت خانه جلو برو. به کجا می‌رسی؟",{type:"number-line",start:14,delta:8},"22","چند پرش لازم داری تا به ۲۰ برسی؟"],
    ["در ۳ ردیف ۴تایی چند ستاره داریم؟",{type:"array-grid",rows:3,cols:4},"12","اگر هر ردیف را یک دسته بگیری، هر بار چند تا اضافه می‌شود؟"],
    ["۱۲ گوهر را بین ۳ دوست تقسیم کن. سهم هر نفر چند تاست؟",{type:"equal-share",total:12,groups:3},"4","اگر هر بار به هر دوست یک گوهر بدهی، چند دور می‌شود؟"],
    ["چه کسری از نوار آبی است؟",{type:"fraction-bar",total:5,lit:2},"2/5","چند قسمت برابر می‌بینی؟ چند تا آبی است؟"],
    ["کسر بزرگ‌تر را بنویس.",{type:"fraction-compare",denom:6,left:2,right:5},"5/6","کدام نوار قسمت‌های آبی بیشتری دارد؟"],
    ["کسرهای آبی دو نوار را با همان مخرج جمع کن.",{type:"fraction-add",denom:6,a:2,b:3},"5/6","اندازهٔ هر تکه ثابت است. چند تکهٔ آبی داریم؟"],
    ["محیط این مستطیل چند واحد است؟",{type:"polygon",width:5,height:3},"16","برای یک دور کامل، از هر ضلع چند بار می‌گذری؟"]
  ];
  const zones = ["درهٔ عددها","جنگل دسته‌ها","جزیرهٔ کسرها","دژ شکل‌ها"].map((title,i)=>({
    id:String(i),title,requiredLevel:i+1,victories:0,bossName:["غول شمارشگر","نگهبان جنگل","اژدهای کسرها","غول دژ"][i],rewardBadge:"badge"+i
  }));
  const profile={level:1,stars:0,xp:0,nextLevelXp:100,avatarId:"explorer-blue",companionName:"فندق",unlockedItems:[]};
  const shop=["کلاه جادوگر","شنل ستاره‌ای","جغد دانا","چوب جادویی","تاج قهرمان"].map((title,i)=>({id:String(i),title,costStars:[10,15,25,30,40][i]}));
  const runs=new Map();
  let activeQuest=null;
  function challenge(q){
    const order=[[0,1,0],[2,3,2],[4,5,6],[7,7,7]];
    const [prompt,visual,answer,hint]=questions[order[q.zoneId][3-q.bossHp]];
    Object.assign(q,{prompt,visual,answer,hint});
  }
  const key = "slvr.math-world.demo.v1";
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (saved) {
      Object.assign(profile,saved.profile);
      zones.forEach((zone,i)=>zone.victories=saved.wins[i]);
      shop.forEach(item=>item.owned=saved.owned.includes(item.id));
      for (const run of saved.runs) {
        challenge(run);
        runs.set(run.zoneId,run);
      }
      activeQuest=runs.get(saved.active) || null;
    }
  } catch {
    // Storage can be unavailable in private browsing or local previews.
  }
  function play(path,data){
    if(path==="state"){
      for(const z of zones) z.unlocked=profile.level>=z.requiredLevel;
      return {profile,zones,shop,activeQuest};
    }
    if(path==="avatar"){
      if(/@|https?:|www\.|[۰-۹0-9٠-٩]{8}/i.test(data.companionName)) throw Error("personal-info");
      if(!data.companionName) throw Error("invalid");
      return Object.assign(profile,data);
    }
    if(path==="shop/unlock"){
      const item=shop[data.itemId];
      if(item.owned) return;
      if(profile.stars<item.costStars) throw Error("insufficient-stars");
      profile.stars-=item.costStars;
      item.owned=true;
      return;
    }
    if(path==="quest/start"){
      const zone=zones[data.zoneId];
      activeQuest=runs.get(zone.id);
      if(!activeQuest){
        activeQuest={zoneId:zone.id,questId:zone.id,encounterName:zone.bossName,bossHp:3,maxBossHp:3,playerShields:3};
        challenge(activeQuest);
        runs.set(zone.id,activeQuest);
      }
      return {quest:activeQuest};
    }
    const q=activeQuest;
    if(path==="quest/hint") return {hint:q.hint};
    const answer=data.answer.replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)%16)).replace(/\s/g,"");
    if(answer!==q.answer){
      q.playerShields=Math.max(1,q.playerShields-1);
      return {quest:q,tutorHint:q.hint};
    }
    if(--q.bossHp){
      challenge(q);
      return {hit:true,quest:q,battleMessageFa:"آفرین! یک قدم به پیروزی نزدیک‌تر شدی."};
    }
    const zone=zones[q.zoneId];
    zone.victories++;
    runs.delete(zone.id);
    activeQuest=null;
    profile.xp+=60;
    profile.stars+=15;
    profile.level=1+Math.floor(profile.xp/100);
    profile.nextLevelXp=profile.level*100;
    return {victory:true,rewards:{xp:60,stars:15,badge:zone.rewardBadge,newLevel:profile.level}};
  }
  return (path,data)=>{
    const result=play(path,data);
    if(path!=="state" && path!=="quest/hint"){
      const snapshot={
        profile,
        wins:zones.map(zone=>zone.victories),
        owned:shop.filter(item=>item.owned).map(item=>item.id),
        active:activeQuest?.zoneId,
        runs:Array.from(runs.values(),({zoneId,questId,encounterName,bossHp,maxBossHp,playerShields})=>
          ({zoneId,questId,encounterName,bossHp,maxBossHp,playerShields}))
      };
      try {
        sessionStorage.setItem(key,JSON.stringify(snapshot));
      } catch {
        // Continue in memory if the browser refuses storage.
      }
    }
    return result;
  };
}
