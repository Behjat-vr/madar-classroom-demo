"use strict";
const tutorEngine = (() => {
  const fa = value => String(value).replace(/\d/g,d => "۰۱۲۳۴۵۶۷۸۹"[d]);
  const modes = ["diagnosis", "lesson", "practice", "assessment", "homework", "done"];
  const labels = {
    diagnosis:"سنجش آغازین", lesson:"آموزش", practice:"تمرین با استاد رضایی",
    assessment:"سنجش پایانی", homework:"تکلیف", done:"جمع‌بندی"
  };
  const skills = [
    {name:"خواندن کسر", lesson:"دایره یا نوار را به قسمت‌های مساوی تقسیم کن. تعداد همهٔ قسمت‌ها مخرج است. تعداد قسمت‌های رنگی صورت است.", example:"اگر از ۵ قسمت مساوی، ۲ قسمت رنگی باشد، کسر ۲/۵ است.",
      hint:"اول همهٔ قسمت‌ها را بشمار. بعد فقط قسمت‌های رنگی را بشمار.", adult:"یک نوار کاغذی را به پنج قسمت مساوی تقسیم کنید. دو قسمت را رنگ کنید تا کودک کسر را بنویسد."},
    {name:"مقایسهٔ کسرهای هم‌مخرج", lesson:"وقتی مخرج‌ها برابرند، اندازهٔ قسمت‌ها در دو کل هم‌اندازه یکی است. کسری بزرگ‌تر است که قسمت‌های بیشتری دارد.", example:"۲/۷ و ۵/۷ هر دو قسمت‌های یک‌هفتمی دارند. پس ۵/۷ بزرگ‌تر است.",
      hint:"مخرج‌های این دو کسر برابرند. فقط عددهای بالای خط کسر را مقایسه کن.", adult:"دو نوار هم‌اندازه را به تعداد قسمت مساوی تقسیم کنید. از کودک بخواهید با رنگ‌کردن، کسر بزرگ‌تر را نشان دهد."},
    {name:"جمع کسرهای هم‌مخرج", lesson:"مخرج اندازهٔ قسمت‌ها را نشان می‌دهد. اگر اندازهٔ قسمت‌ها یکسان باشد، فقط تعدادشان را جمع می‌کنیم و مخرج همان می‌ماند.", example:"۱/۸ و ۲/۸ روی هم ۳/۸ می‌شوند، چون یک هشتم و دو هشتم یعنی سه هشتم.",
      hint:"عددهای بالای خط کسر را جمع کن. عدد پایین خط همان عدد قبلی است.", adult:"چند قطعهٔ هم‌اندازه از یک نوار را در دو دسته بگذارید. کودک هر دسته و سپس مجموع را به صورت کسر بنویسد."}
  ];
  const phaseSlot = {diagnosis:0, practice:1, assessment:3, homework:4};
  const pairs = [
    [[3,5],[2,7],[4,9],[3,8],[5,11],[2,9],[4,11]],
    [[2,4,6],[5,3,8],[2,2,7],[3,6,9],[5,2,11],[4,1,6],[2,6,11]],
    [[1,3,7],[2,3,9],[4,2,11],[2,4,7],[3,2,8],[1,2,5],[1,4,9]]
  ];
  const frac = (a,b) => fa(a) + "/" + fa(b);
  const day = 86_400_000;
  const newAssignment = (now = Date.now()) => ({issued:now,due:now+3*day,submitted:null,revision:0,extended:false});
  const initial = () => ({version:1, phase:"diagnosis", position:0, attempt:0, aided:false, order:[0,1,2], homework:[], results:[], round:0, assignment:null, submissions:[]});
  const normalize = value => value.normalize("NFKC").replace(/[۰-۹]/g,d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
    .replace(/[٠-٩]/g,d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[يى]/g,"ی").replace(/ك/g,"ک")
    .replace(/[⁄∕]/g,"/").replace(/[\u064B-\u065F\u200E\u200F\u061C]/g,"").replace(/\u200C/g," ").trim();
  const numerators = {یک:1,یه:1,دو:2,سه:3,چهار:4,پنج:5,شش:6,هفت:7,هشت:8,نه:9,ده:10,یازده:11};
  const denominators = {دوم:2,سوم:3,چهارم:4,پنجم:5,ششم:6,هفتم:7,هشتم:8,نهم:9,دهم:10,یازدهم:11};

  function topic(s) {
    if (s.phase === "lesson" || s.phase === "practice") return s.order[Math.floor(s.position/2)];
    if (s.phase === "homework") return s.homework[s.position];
    return s.position;
  }
  function question(s) {
    if (!Object.hasOwn(phaseSlot,s.phase)) return null;
    const skill = topic(s);
    const slot = phaseSlot[s.phase] + (s.phase === "practice" ? s.position % 2 : 0);
    const revision = s.phase === "homework" ? (s.assignment?.revision ?? 0) : 0;
    const [a,b,c] = pairs[skill][(slot + s.round*5 + revision) % pairs[skill].length];
    if (skill === 0) return {skill, prompt:"چه کسری از نوار رنگی است؟", n:a, d:b, bar:{lit:a,count:b}, explain:"از " + fa(b) + " بخش مساوی، " + fa(a) + " بخش رنگی است. پس جواب " + frac(a,b) + " است."};
    if (skill === 1) return {skill, prompt:"کدام کسر بزرگ‌تر است؟ اگر برابرند، بگو «برابر».", expression:[frac(a,c), "در برابر", frac(b,c)], choices:[frac(a,c),frac(b,c)], n:Math.max(a,b), d:c, equal:a===b,
      explain:a===b ? "هر دو کسر " + frac(a,c) + " هستند و ارزش یکسانی دارند." : "مخرج‌ها برابرند. " + fa(Math.max(a,b)) + " از " + fa(Math.min(a,b)) + " بیشتر است، پس " + frac(Math.max(a,b),c) + " بزرگ‌تر است."};
    return {skill, prompt:"مجموع این دو کسر را بنویس.", expression:[frac(a,c), "+", frac(b,c)], n:a+b, d:c, terms:[a,b],
      explain:fa(a) + " و " + fa(b) + " روی هم " + fa(a+b) + " می‌شوند. مخرج " + fa(c) + " می‌ماند. جواب " + frac(a+b,c) + " است."};
  }
  function labState(phase,skill,round) {
    const state = {...initial(),phase,round};
    if (phase === "practice") state.order = [skill,...state.order.filter(i => i !== skill)];
    else state.position = skill;
    return state;
  }
  function describeQuestion(q) {
    const visual = q.bar
      ? "نوار " + fa(q.bar.count) + " قسمت مساوی دارد و " + fa(q.bar.lit) + " قسمت آن رنگی است."
      : q.expression.join(" ");
    return q.prompt + " " + visual;
  }
  function readAnswer(q,value) {
    const v = normalize(value).replace(/[.!؟?]/g,"").trim()
      .replace(/^(?:جوابم|جواب|پاسخ من|پاسخ)\s*(?:اینه|می شود)?\s*[:،]?\s+/,"")
      .replace(/\s+(?:است|هست|می شود)$/,"");
    if (/^(برابر|مساوی|هر دو|هر دو برابرند|هر دو برابر هستند|یکسان|=)$/.test(v)) return {equal:true};
    if (q.skill === 1 && /^(اول|اولی|دوم|دومی)$/.test(v)) return readAnswer(q,q.choices[/^اول/.test(v) ? 0 : 1]);
    const numeric = v.match(/^(\d{1,5})\s*\/\s*(\d{1,5})$/);
    if (numeric) return {n:Number(numeric[1]),d:Number(numeric[2])};
    const words = v.match(/^(\S+)\s+(?:از\s+)?(\S+)$/);
    if (words && Object.hasOwn(numerators,words[1])) {
      if (Object.hasOwn(denominators,words[2])) return {n:numerators[words[1]],d:denominators[words[2]]};
      if (Object.hasOwn(numerators,words[2]) && v.includes(" از ")) return {n:numerators[words[1]],d:numerators[words[2]]};
    }
    const parts = v.match(/^(\d{1,5})\s+(?:بخش\s+)?از\s+(\d{1,5})(?:\s+بخش)?$/);
    if (parts) return {n:Number(parts[1]),d:Number(parts[2])};
    if (/^\d{1,5}$/.test(v) || Object.hasOwn(numerators,v)) return {partial:true};
    return null;
  }
  function restore(raw) {
    if (!raw || raw.version !== 1 || !modes.includes(raw.phase)) return initial();
    const isSkill = i => Number.isInteger(i) && i >= 0 && i < skills.length;
    if (!Array.isArray(raw.order) || new Set(raw.order).size !== 3 || raw.order.length !== 3 || !raw.order.every(isSkill)) return initial();
    if (!Array.isArray(raw.homework) || raw.homework.length > 3 || !raw.homework.every(isSkill)) return initial();
    const limits = {diagnosis:3,lesson:6,practice:6,assessment:3,homework:raw.homework.length,done:1};
    if (!Number.isInteger(raw.position) || raw.position < 0 || raw.position >= limits[raw.phase]) return initial();
    if (!Array.isArray(raw.results) || !Number.isInteger(raw.round) || raw.round < 0 || raw.round > 10000) return initial();
    const validOutcome = r => r && isSkill(r.skill) && ["independent","guided","review"].includes(r.outcome);
    const results = raw.results.filter(r => validOutcome(r) && Object.hasOwn(phaseSlot,r.phase));
    const time = value => Number.isSafeInteger(value) && value > 0 && value <= 8.64e15;
    const validAssignment = a => a && time(a.issued) && time(a.due) && a.due >= a.issued &&
      (a.submitted === null || time(a.submitted)) && Number.isInteger(a.revision) && a.revision >= 0 && a.revision <= 1;
    const needsAssignment = ["homework","done"].includes(raw.phase) && raw.homework.length;
    const assignment = needsAssignment ? (validAssignment(raw.assignment) ? raw.assignment : newAssignment()) : null;
    const submissions = Array.isArray(raw.submissions) ? raw.submissions.filter(entry => validAssignment(entry) &&
      time(entry.submitted) && Array.isArray(entry.outcomes) && entry.outcomes.every(validOutcome)) : [];
    return {...initial(), phase:raw.phase, position:raw.position, order:raw.order, homework:raw.homework, results,
      round:raw.round, assignment, submissions, aided:raw.aided === true, attempt:Number.isInteger(raw.attempt) ? Math.max(0,Math.min(2,raw.attempt)) : 0};
  }
  function progress(s,outcome) {
    const skill = topic(s);
    const next = {...s, results:[...s.results,{phase:s.phase,skill,outcome}], position:s.position+1, attempt:0, aided:false};
    if (s.phase === "diagnosis" && next.position === 3) {
      const weak = new Set(next.results.filter(r => r.phase === "diagnosis" && r.outcome !== "independent").map(r => r.skill));
      next.order = [0,1,2].sort((a,b) => Number(weak.has(b))-Number(weak.has(a)));
      return {...next,phase:"lesson",position:0};
    }
    if (s.phase === "practice" && next.position === 6) return {...next,phase:"assessment",position:0};
    if (s.phase === "practice" && next.position % 2 === 0) return {...next,phase:"lesson"};
    if (s.phase === "assessment" && next.position === 3) {
      const weak = next.results.filter(r => r.phase === "assessment" && r.outcome !== "independent").map(r => r.skill);
      return {...next, phase:"homework", position:0, homework:weak.length ? weak : [1,2], assignment:newAssignment()};
    }
    if (s.phase === "homework" && next.position === s.homework.length) return {...next,phase:"done",position:0};
    return next;
  }
  function guidance(q,a) {
    if (a.d === 0) return "مخرج نمی‌تواند صفر باشد. مخرج نشان می‌دهد که کل چند قسمت مساوی دارد.";
    if (a.equal) return q.skill === 1 ? "صورت‌ها را بشمار. بعد بگو کدام کسر بزرگ‌تر است." : "جواب این تمرین یک کسر است. " + skills[q.skill].hint;
    if (q.skill === 0 && a.n === q.d && a.d === q.n) return "به نظر می‌رسد دو عدد جایشان عوض شده. تعداد همهٔ قسمت‌ها را پایین خط بگذار.";
    if (q.skill === 2 && a.d === q.d * 2) return "صورت‌ها را جمع کن. اندازهٔ هر قسمت همان است، پس مخرج را یک بار بنویس.";
    if (q.equal) return "ببین دو صورت و دو مخرج چه رابطه‌ای دارند. اگر هر دو جفت برابرند، «برابر» را بفرست.";
    return skills[q.skill].hint;
  }
  function answer(s,value) {
    const q = question(s);
    if (!q) return {state:s,text:"سؤال درسی‌ات را بپرس یا دکمهٔ ادامهٔ جلسه را بزن."};
    const a = readAnswer(q,value);
    if (!a || a.partial) {
      return {state:s,text:a?.partial ? "یک عدد نوشتی. کسر را با دو عدد بفرست، مثل «۱/۲». برای مقایسه می‌توانی «اولی»، «دومی» یا «برابر» هم بنویسی." :
        "می‌توانی جواب را مثل «سه چهارم» یا «۳/۴» بنویسی. سؤال درسی‌ات را هم می‌توانی بپرسی."};
    }
    const correct = isCorrect(q,a);
    if (correct) return {state:progress(s,s.aided || s.attempt ? "guided" : "independent"), text:"درست حل کردی. " + q.explain};
    if (s.phase === "diagnosis" || s.phase === "assessment") {
      return {state:progress(s,"review"),text:s.phase === "diagnosis" ? "جوابت ثبت شد. از این پاسخ برای انتخاب درس استفاده می‌کنم." : "این مهارت در تکلیف مرور می‌شود. حالا سؤال بعدی را ببین."};
    }
    if (s.attempt >= 2) return {state:progress(s,"review"),text:"بیا راه حل را با هم ببینیم. " + q.explain + " برای تمرین با یک بزرگ‌تر، این پیشنهاد را به او نشان بده. " + skills[q.skill].adult};
    return {state:{...s,attempt:s.attempt+1,aided:true},text:guidance(q,a)};
  }
  function isCorrect(q,a) {
    return q.equal ? a.equal === true : !a.equal && (q.skill === 1 ? a.n === q.n && a.d === q.d : a.d > 0 && a.n*q.d === q.n*a.d);
  }
  function classwork(skill, seed) {
    return question({...initial(),phase:"homework",homework:[skill],round:seed % 7});
  }
  function completeClasswork(q,value) {
    const a = readAnswer(q,value);
    return a && !a.partial ? {correct:isCorrect(q,a), explanation:q.explain} : null;
  }
  function command(s,action) {
    const q = question(s);
    if (action === "practice" && s.phase === "lesson") return {state:{...s,phase:"practice"},text:"حالا تو امتحان کن. جوابت را در کادر پایین بفرست."};
    if (action === "restart" && s.phase === "done" && (!s.assignment || s.assignment.submitted)) {
      return {state:{...initial(),round:(s.round+1)%10001,submissions:s.submissions},text:"جلسهٔ تازه شروع شد. اول با یک سؤال کوتاه ببینیم یادت مانده چه‌طور کسر بنویسی."};
    }
    if (action === "submit-homework" && s.phase === "done" && s.assignment && !s.assignment.submitted) {
      const assignment = {...s.assignment,submitted:Date.now()};
      const outcomes = s.results.filter(r => r.phase === "homework");
      return {state:{...s,assignment,submissions:[...s.submissions,{...assignment,outcomes}]},text:"تکلیفت تحویل شد. بازخورد هر مهارت در بخش تکلیف‌ها آماده است."};
    }
    if (action === "extend-homework" && s.assignment && !s.assignment.submitted && !s.assignment.extended) {
      const due = Math.max(Date.now(),s.assignment.due)+2*day;
      return {state:{...s,assignment:{...s.assignment,due,extended:true}},text:"مهلت تازه ثبت شد."};
    }
    if (action === "retry-homework" && s.phase === "done" && s.assignment?.submitted && s.assignment.revision === 0) {
      const due = Math.max(s.assignment.due,Date.now()+day);
      const assignment = {...s.assignment,submitted:null,revision:1,due};
      return {state:{...s,assignment,phase:"homework",position:0,attempt:0,aided:false,results:s.results.filter(r => r.phase !== "homework")},text:"یک نسخهٔ تازه از تمرین‌ها آماده است. بازخورد تحویل قبلی در تکلیف‌ها باقی می‌ماند."};
    }
    if (action === "skip" && q) return {state:progress(s,"review"),text:"این سؤال را برای مرور در نظر می‌گیرم. می‌توانی از همین‌جا ادامه بدهی."};
    if (action === "hint" && s.phase === "lesson") {
      return {state:s,text:skills[topic(s)].example + " وقتی آماده شدی یک نمونه را با هم تمرین می‌کنیم."};
    }
    if (action === "hint" && q) {
      if (s.phase === "diagnosis" || s.phase === "assessment") return {state:s,text:"می‌توانی خودت امتحان کنی یا با «بگذار برای مرور» بروی سراغ سؤال بعد. راهنمای حل در بخش آموزش و تکلیف در دسترس است."};
      const skill = skills[q.skill];
      return {state:{...s,aided:true},text:s.aided ? skill.example : skill.hint};
    }
    return {state:s,text:"می‌توانی یک مثال دیگر بخواهی یا جلسه را از همین‌جا ادامه دهی."};
  }
  function say(s,value) {
    const v = normalize(value);
    if (!v) return {state:s,text:"هر وقت آماده بودی، جواب یا سؤالت را بفرست. برای استراحت می‌توانی از صفحه خارج شوی."};
    if (/^(نمیدانم|نمی ?دانم|نمی ?دونم|کمک|راهنما|سرنخ)[.!؟?]?$/.test(v)) return command(s,"hint");
    let index = -1;
    if (/(جمع|به علاوه)/.test(v)) index = 2;
    else if (/(مقایسه|بزرگ ?تر|کوچک ?تر)/.test(v) && /[؟?]|چطور|چگونه|چجوری|توضیح|مثال|چرا|کدام|کدوم/.test(v)) index = 1;
    else if (/(مخرج|صورت|کسر)/.test(v) && /[؟?]|چی|بگو|توضیح|یعنی|چرا/.test(v)) index = 0;
    else if (/^(مثال|مثال بزن|یه مثال|یک مثال|توضیح بده)[.!؟?]?$/.test(v)) index = question(s)?.skill ?? (s.phase === "lesson" ? topic(s) : 0);
    if (index >= 0) {
      const q = question(s);
      const tested = q && (s.phase === "diagnosis" || s.phase === "assessment");
      if (tested) return command(s,"hint");
      return {state:q && index === q.skill ? {...s,aided:true} : s,text:skills[index].lesson + " " + skills[index].example};
    }
    return answer(s,v);
  }
  return {initial,restore,question,topic,say,command,skills,labels,modes,classwork,completeClasswork,labState,describeQuestion,readAnswer,newAssignment};
})();
if (typeof module === "object" && module.exports) module.exports = tutorEngine;
