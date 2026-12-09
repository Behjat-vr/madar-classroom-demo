"use strict";
function mountTeacherWork(root, tell, selectWork) {
  const engine = tutorEngine;
  const key = "slvr.zheli.chat-homework.v1:" + new URL(".",location.href).pathname;
  const fa = n => n.toLocaleString("fa-IR");
  const date = n => new Intl.DateTimeFormat("fa-IR",{month:"long",day:"numeric",timeZone:"Asia/Tehran"}).format(n);
  const outcomes = {independent:"مستقل",guided:"با راهنمایی",review:"نیاز به مرور"};
  const desk = document.createElement("section");
  desk.className = "teacher-work";
  desk.setAttribute("aria-label","تمرین و تکلیف استاد رضایی");
  root.append(desk);
  let practice = null, homework = null, current = null, round = 0, skill = 0, locked = false, volatile = false, onBoard = false, sessionRole = null;
  const isStaticDemo = document.body?.hasAttribute("data-static-demo") || location.hostname.endsWith(".github.io") || location.protocol === "file:";
  if (!isStaticDemo) {
    fetch("/api/school/agent-tools",{credentials:"same-origin",cache:"no-store"})
      .then(r => r.ok ? r.json() : null)
      .then(v => { if (v && typeof v.role === "string") { sessionRole = v.role; draw(); } })
      .catch(() => {});
  }
  function canEditLabSettings() {
    return sessionRole !== "student" && sessionRole !== "parent";
  }
  async function runSchoolTool(tool,args) {
    try {
      const r = await fetch("/api/school/agent-tools",{
        method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",cache:"no-store",
        body:JSON.stringify({tool,args})
      });
      const v = await r.json();
      if (!r.ok) { tell(v.details?.message || "اجرای این ابزار در نشست فعلی ممکن نشد."); return; }
      if (tool === "set_learning_habit_or_break") tell(v.supportiveMessage + " (بدون اثر روی نمره)");
      else if (tool === "plan_spaced_review") tell(v.summary);
    } catch { tell("اتصال به سرور مدرسه برقرار نشد."); }
  }
  function read() {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return volatile ? homework : null;
      const s = engine.restore(JSON.parse(raw));
      return s.assignment ? s : null;
    } catch { volatile = true; return homework; }
  }
  homework = read();
  if (homework && !homework.assignment.submitted) {
    current = "homework";
    skill = homework.homework[0];
  }

  function node(tag,text) {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    return n;
  }
  function button(text,run,disabled = false) {
    const b = node("button",text);
    b.type = "button";
    b.disabled = disabled || locked;
    b.onclick = run;
    return b;
  }
  function activeState() { return current === "exercise" ? practice : current === "homework" ? homework : null; }
  function board() {
    const s = activeState();
    if (!s || s.phase === "done") return null;
    return {skill:engine.topic(s),round:s.round,phase:s.phase};
  }
  function stamp(s) {
    return s && [s.assignment.issued,s.phase,s.round,s.position,s.attempt,s.aided,s.assignment.submitted].join("/");
  }
  async function changeHomework(update) {
    const action = () => {
      if (!volatile) homework = read();
      const next = update(homework);
      if (next && next !== homework) {
        homework = next;
        try { localStorage.setItem(key,JSON.stringify(next)); volatile = false; }
        catch { volatile = true; }
      }
      draw();
    };
    if (navigator.locks) await navigator.locks.request(key,action);
    else action();
  }
  const settingsKey = key + ".editor";
  let settings = {count:2,days:3,hints:true};
  function validSettings(v) {
    return v && [1,2,3].includes(v.count) && Number.isInteger(v.days) && v.days >= 1 && v.days <= 14 && typeof v.hints === "boolean";
  }
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey));
    if (validSettings(saved)) settings = saved;
  } catch { /* Defaults also work when storage is unavailable. */ }
  function configure(next) {
    if (locked || !canEditLabSettings() || !validSettings(next)) return;
    settings={count:next.count,days:next.days,hints:next.hints};
    try {localStorage.setItem(settingsKey,JSON.stringify(settings));} catch {volatile=true;}
    draw();tell("تنظیمات آزمایشگاه اعمال شد.");
  }
  function revise(count,days) {
    if (locked || !canEditLabSettings() || !validSettings({count,days,hints:true})) return;
    return changeHomework(latest=>{
      if (!latest || latest.phase!=="homework" || latest.assignment.submitted) {tell("برای ویرایش، یک تکلیف باز لازم است.");return latest;}
      if (count<=latest.position) {tell("تعداد سؤال باید از تعداد پاسخ‌های ثبت‌شده بیشتر باشد.");return latest;}
      tell("تعداد سؤال و مهلت تکلیف به‌روز شد.");
      return {...latest,homework:Array(count).fill(latest.homework[0]),assignment:{...latest.assignment,due:Date.now()+days*86400000}};
    });
  }
  function editor() {
    const details = node("details");
    if (!canEditLabSettings()) {
      details.append(node("summary","ابزارهای یادگیری من"));
      const row = node("div"); row.className = "teacher-work-actions";
      if (sessionRole === "student") {
        row.append(
          button("برنامهٔ مرور امروز",() => void runSchoolTool("plan_spaced_review",{})),
          button("خسته‌ام / وقفهٔ کوتاه",() => void runSchoolTool("set_learning_habit_or_break",{mood:"tired"}))
        );
      }
      const studio = node("a",sessionRole === "parent" ? "گزارش فرزند و توصیه‌های معلم" : "درس‌ها و بسته‌های رسمی کلاس من");
      studio.href = "lesson-studio.html";
      row.append(studio);
      details.append(row);
      return details;
    }
    details.append(node("summary","ویرایشگر آزمایشگاه"));
    function number(label,maximum,value) {
      const field = node("input");
      field.type="number";field.min=1;field.max=maximum;field.value=value;
      const wrap=node("label",label+" ");wrap.append(field);details.append(wrap);
      return field;
    }
    const count=number("تعداد سؤال تکلیف جدید",3,settings.count);
    const days=number("مهلت به روز",14,settings.days);
    const hints=node("input");hints.type="checkbox";hints.checked=settings.hints;
    const label=node("label","نمایش دکمهٔ سرنخ ");label.append(hints);details.append(label);
    details.append(button("ذخیرهٔ تنظیمات",()=>{
      const next={count:count.valueAsNumber,days:days.valueAsNumber,hints:hints.checked};
      if (!validSettings(next)) {count.reportValidity();days.reportValidity();return;}
      configure(next);
    }));
    if (homework?.phase==="homework") details.append(button("اعمال تعداد و مهلت روی تکلیف باز",()=>revise(count.valueAsNumber,days.valueAsNumber)));
    const studio=node("a","ساخت درس، بانک سؤال و انتشار برای کلاس");
    studio.href="lesson-studio.html"; details.append(studio);
    return details;
  }
  function task(kind,chosen,count = settings.count,days = settings.days) {
    if (locked || !["exercise","homework"].includes(kind) || !engine.skills[chosen]) return;
    onBoard = false;
    selectWork();
    skill = chosen;
    current = kind;
    if (kind === "exercise") {
      practice = engine.labState("practice",skill,round++ % 7);
      draw();
      return;
    }
    return changeHomework(previous => {
      if (previous && !previous.assignment.submitted) {
        skill = previous.homework[0];
        tell("تکلیف بازت همین‌جاست. می‌توانی از همان سؤال ادامه بدهی.");
        return previous;
      }
      const seed = previous ? previous.round+1 : round++;
      return {...engine.initial(),phase:"homework",round:seed % 7,homework:Array(count).fill(chosen),
        assignment:{...engine.newAssignment(),due:Date.now()+days*86400000},submissions:previous?.submissions || []};
    });
  }
  function handle(text,hint = false) {
    const s = activeState();
    const q = s && engine.question(s);
    if (locked || !q || (!hint && !engine.readAnswer(q,text))) return false;
    const apply = state => hint ? engine.command(state,"hint") : engine.say(state,text);
    if (current === "exercise") {
      const result = apply(s);
      practice = result.state;
      tell(result.text);
      if (practice.results.length) {
        const outcome = practice.results[0].outcome;
        practice = null;
        if (!homework || homework.assignment.submitted) tell("حالا همین مهارت را با چند سؤال تازه در خانه تمرین کن.");
        return Promise.resolve(task("homework",q.skill,outcome === "independent" ? settings.count : Math.min(3,settings.count+1))).then(() => true);
      }
      draw();
    } else {
      const before = stamp(s);
      return changeHomework(latest => {
        if (stamp(latest) !== before) { tell("تکلیف در صفحهٔ دیگری تغییر کرد. سؤال فعلی را ببین."); return latest; }
        const result = apply(latest);
        tell(result.text);
        if (result.state.position !== latest.position && result.state.phase === "homework") result.state.round = (latest.round+1)%7;
        return result.state;
      }).then(() => true);
    }
    return true;
  }
  function guidance(seen) {
    const s = activeState(), b = board();
    if (!s || !b || !seen || b.phase !== seen.phase || b.skill !== seen.skill || b.round !== seen.round) return;
    if (current === "exercise") practice = {...s,aided:true};
    else {
      const before = stamp(s);
      return changeHomework(latest => stamp(latest) === before ? {...latest,aided:true} : latest);
    }
  }
  function submit() {
    return changeHomework(latest => {
      if (latest?.phase !== "done" || latest.assignment.submitted) return latest;
      const result = engine.command(latest,"submit-homework");
      tell(result.text);
      return result.state;
    });
  }
  function localRequest(text,defaultSkill) {
    const request = text.trim().replace(/[‌.،؟!]/g," ").replace(/\s+/g," ").trim();
    if (/^(?:لطفا |لطفاً )?(?:تکلیفم(?: رو| را)? تحویل بده|تحویل تکلیف)$/.test(request) && homework) {
      return () => {
        current = "homework"; onBoard = false; selectWork(); draw();
        if (homework.phase === "done" && !homework.assignment.submitted) return submit();
        tell(homework.assignment.submitted ? "این تکلیف را قبلاً تحویل دادی." : "اول سؤال‌های باقی‌مانده را حل کن تا تکلیفت آمادهٔ تحویل شود.");
      };
    }
    const match = /^(?:لطفا |لطفاً )?(?:یه |یک )?(تمرین|تکلیف) (?:بهم )?بده$/.exec(request);
    if (match) return () => task(match[1] === "تمرین" ? "exercise" : "homework",defaultSkill ?? skill);
    return null;
  }
  function renderHomeworkPage() {
    const target = document.getElementById("chat-homework-summary");
    if (!target) return;
    target.hidden = !homework;
    target.replaceChildren();
    if (!homework) return;
    target.append(node("h2","تکلیف گفت‌وگو با استاد رضایی"),node("p",summary()));
    if (!homework.assignment.submitted) {
      const a = node("a",homework.phase === "done" ? "تحویل تکلیف" : "ادامهٔ تکلیف با استاد رضایی");
      a.href = "index.html?work=homework#lab";
      target.append(a);
    }
    for (const entry of [...homework.submissions].reverse()) {
      target.append(node("p","تحویل " + date(entry.submitted) + " · " + entry.outcomes.map((r,i) => "سؤال " + fa(i+1) + " " + outcomes[r.outcome]).join("، ")));
    }
  }
  function summary() {
    const a = homework.assignment;
    const completed = homework.results.length;
    return engine.skills[homework.homework[0]].name + " · " + fa(completed) + " از " + fa(homework.homework.length) +
      " سؤال بررسی شده · " + (a.submitted ? "تحویل شد" : "مهلت " + date(a.due));
  }
  function draw() {
    const toolbar = node("div");
    toolbar.className = "teacher-work-actions";
    const select = node("select");
    select.setAttribute("aria-label","موضوع تمرین یا تکلیف");
    engine.skills.forEach((v,i) => {const option=node("option",v.name); option.value=i; select.append(option);});
    select.value = String(skill);
    select.disabled = locked;
    select.onchange = () => { skill = Number(select.value); };
    toolbar.append(select,button("تمرین بده",() => task("exercise",skill)),button(homework && !homework.assignment.submitted ? "ادامهٔ تکلیف" : "تکلیف بده",() => task("homework",skill)));
    const edit=editor();
    if (canEditLabSettings()) {
      const tools=node("div"); tools.className="teacher-work-actions"; edit.append(tools);
      tools.append(button("افزودن تمرین",()=>task("exercise",skill)),button("افزودن یا بازکردن تکلیف",()=>task("homework",skill)));
      const topicSelect=select.cloneNode(true);topicSelect.value=select.value;
      topicSelect.onchange=()=>{skill=Number(topicSelect.value);select.value=topicSelect.value;};
      select.onchange=()=>{skill=Number(select.value);topicSelect.value=select.value;};
      tools.prepend(topicSelect);
      if (activeState() && board()) tools.append(button("راهنمای فعالیت",()=>handle("",true),!settings.hints));
      if (homework && homework.phase==="done" && !homework.assignment.submitted) tools.append(button("تحویل از ویرایشگر",submit));
      if (document.getElementById("lab-skill")) {
        for (const [mode,title] of [["practice","بازکردن تختهٔ تمرین"],["assessment","شروع سنجش مستقل"]]) {
          tools.append(button(title,()=>openBoard(mode,skill)));
        }
      }
    }
    desk.replaceChildren(toolbar,edit);
    const s = activeState();
    if (s && !onBoard) {
      const pane = node("div");
      pane.className = "teacher-work-sheet";
      const isHomework = current === "homework";
      pane.append(node("strong",isHomework ? "تکلیف من" : "تمرین با استاد رضایی"));
      if (isHomework) pane.append(node("p",summary()));
      const q = engine.question(s);
      if (q) {
        pane.append(node("h3",q.prompt));
        if (q.bar) {
          const strip = node("div");
          strip.className = "teacher-strip";
          strip.setAttribute("role","img");
          strip.setAttribute("aria-label",fa(q.bar.lit) + " قسمت رنگی از " + fa(q.bar.count) + " قسمت مساوی");
          for (let i=0;i<q.bar.count;i++) strip.append(node("i",i<q.bar.lit ? "•" : ""));
          pane.append(strip);
        } else {
          const expression = node("p",q.expression.join("  "));
          expression.dir = "ltr"; pane.append(expression);
        }
        pane.append(node("small","جوابت را در کادر پیام پایین بفرست."));
        if(settings.hints) pane.append(button("یک سرنخ",() => handle("",true)));
      } else if (isHomework && !s.assignment.submitted) pane.append(button("تحویل تکلیف",submit));
      if (isHomework) {
        const a = node("a","دیدن تکلیف‌های من");
        a.href = "class.html#homework"; pane.append(a);
      }
      desk.append(pane);
    }
    if (volatile) desk.append(node("small","ذخیره در این مرورگر در دسترس نیست. تکلیف تا وقتی صفحه باز است همراهت می‌ماند."));
    renderHomeworkPage();
  }
  window.addEventListener("storage",e => {
    if (e.key === key || e.key === null) { homework = read(); draw(); }
  });
  draw();
  function openBoard(mode,chosen) {
    const picker=document.getElementById("lab-skill");
    if (locked || !picker || !["practice","assessment"].includes(mode) || !engine.skills[chosen]) return;
    document.querySelector(".talk-modes button:last-child").click();
    picker.value=String(chosen);picker.dispatchEvent(new Event("change"));
    document.querySelector('[data-mode="'+mode+'"]').click();
    picker.focus();
  }
  function accepts(text) {
    const s = activeState(), q = s && engine.question(s);
    return !onBoard && q && engine.readAnswer(q,text);
  }
  return {task,revise,openBoard,handle,board,guidance,accepts,localRequest,configure,settings:()=>({...settings}),
    setLocked(value){locked=value;draw();},showBoard(value){onBoard=value;draw();}};
}
