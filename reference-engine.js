"use strict";
// Both the web sandbox and the authenticated game endpoint use this lesson contract.
const referenceLesson = (() => {
  const tutor = typeof module === "object" ? require("./tutor-engine.js") : tutorEngine;
  const version = 1;
  const stages = {practice:"تمرین با استاد رضایی", transfer:"سنجش مستقل", finished:"گزارش جلسه", retention:"سنجش یادداری", archived:"گزارش یادداری"};
  const tools = {answer:"بررسی پاسخ", hint:"پرسش راهنما", example:"مثال آموزشی", next:"شروع سنجش مستقل", retain:"سنجش پس از هفت روز",review:"تمرین جبرانی",refer:"درخواست مرور با آموزگار"};
  const week = 7 * 86400000;
  function initial() {
    return {version, stage:"practice", skill:2, seed:3, attempts:0, aided:false, ready:false, revision:0, due:null, trace:[], message:"هر دو نوار یک اندازه‌اند. حاصل جمع را بنویس."};
  }
  function question(s) {
    return tutor.classwork(s.skill,s.seed + ({practice:0,transfer:1,finished:1,retention:2,archived:2}[s.stage]));
  }
  function available(s, now) {
    if (s.stage === "practice") return s.ready ? ["next"] : ["answer","hint","example"];
    if (s.stage === "transfer" || s.stage === "retention") return ["answer"];
    if(s.stage==="finished" || s.stage==="archived"){
      const actions=[];
      if(s.stage==="finished" && now>=s.due)actions.push("retain");
      if(s.trace.some(e=>e.outcome==="برای مرور") && !s.trace.some(e=>e.tool==="refer"))actions.push("refer");
      if(s.stage==="finished" && s.trace.some(e=>e.phase==="transfer" && e.correct===false) && !s.reviewed)actions.push("review");
      return actions;
    }
    return [];
  }
  function act(old, command, now=Date.now()) {
    if (!available(old,now).includes(command?.tool)) throw Object.assign(new Error("tool-unavailable"),{status:409});
    const s = {...old, revision:old.revision+1};
    const q = question(old);
    const event = {phase:old.stage, tool:command.tool, time:now};
    if (command.tool === "answer") {
      const value = typeof command.value === "string" ? command.value.trim() : "";
      const result = value.length <= 60 && tutor.completeClasswork(q,value);
      if (!result) throw Object.assign(new Error("answer-format"),{status:422});
      event.answer = value;
      event.problem = q.expression?.join(" ") || q.prompt;
      event.correct = result.correct;
      if (s.stage === "practice") {
        s.attempts++;
        if (result.correct || s.attempts >= 3) {
          s.ready=true;
          event.outcome=result.correct ? (s.aided ? "با راهنمایی" : "مستقل") : "برای مرور";
          s.message=result.correct ? "درست حل کردی. حالا با یک مسئله‌ی تازه امتحان کن." : q.explain+" همراه یک بزرگ‌تر اندازه‌ی قسمت‌ها را مقایسه کن.";
        } else {
          s.aided=true;
          const digits=value.normalize("NFKC").replace(/[۰-۹]/g,c=>"۰۱۲۳۴۵۶۷۸۹".indexOf(c)).replace(/[٠-٩]/g,c=>"٠١٢٣٤٥٦٧٨٩".indexOf(c));
          const doubled=Number(digits.split(/\s*[\/⁄∕]\s*/)[1])===2*q.d;
          s.message=doubled ? "شاید مخرج‌ها را هم جمع کردی. وقتی تکه‌ها را کنار هم گذاشتی، اندازه‌ی هر تکه عوض شد؟" : tutor.skills[2].hint;
          event.outcome="نیاز به راهنما";
        }
      } else {
        event.outcome=result.correct ? "مستقل" : "برای مرور";
        s.stage=s.stage==="transfer" ? "finished" : "archived";
        if (s.stage==="finished") s.due=now+week;
        s.message=result.correct ? "این مسئله‌ی تازه را بدون سرنخ حل کردی." : "این بار پاسخ درست نبود. این مهارت را با آموزگارت مرور کن.";
      }
    } else if(command.tool==="refer"){
      s.message="درخواست مرور در گزارش این جلسه ثبت شد.";
    } else if(command.tool==="review"){
      s.stage="practice";s.seed+=3;s.attempts=0;s.ready=false;s.aided=false;s.reviewed=true;s.due=null;
      s.message="یک جمع تازه برای تمرین جبرانی آماده است.";
    } else if (command.tool==="next" || command.tool==="retain") {
      s.stage=command.tool==="next" ? "transfer" : "retention";
      s.message="این مسئله را بدون سرنخ حل کن.";
    } else {
      s.aided=true;
      s.message=command.tool==="example" ? tutor.skills[2].example : tutor.skills[2].hint;
    }
    // Repeated clicks on a hint need no additional evidence.
    if(command.source)event.source=command.source;
    if(Number.isFinite(command.latency))event.latency=command.latency;
    if(command.usage)event.usage=command.usage;
    const last=old.trace.at(-1);
    if (!command.source && last && last.tool===event.tool && ["hint","example"].includes(event.tool) && old.message===s.message) return old;
    s.trace=[...old.trace.slice(-63),event];
    return s;
  }
  function view(s,now=Date.now()) {
    const q=question(s);
    return {version, revision:s.revision,stage:s.stage,phase:stages[s.stage],message:s.message,due:s.due,
      expression:q.expression, bars:s.stage==="practice" ? q.terms.map(lit=>({count:q.d,lit})) : [],
      exampleLine:s.stage==="practice" && s.message===tutor.skills[2].example ? {divisions:8,point:3} : null,
      tools:available(s,now),trace:s.trace};
  }
  return {version, initial, act, view, tools};
})();
if (typeof module === "object" && module.exports) module.exports=referenceLesson;
