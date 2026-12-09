"use strict";
function mountTeacherWork(root, tell, selectWork) {
  const engine = tutorEngine;
  const key = "slvr.zheli.chat-homework.v1:" + new URL(".",location.href).pathname;
  const fa = n => n.toLocaleString("fa-IR");
  const date = n => new Intl.DateTimeFormat("fa-IR",{month:"long",day:"numeric",timeZone:"Asia/Tehran"}).format(n);
  const outcomes = {independent:"مستقل",guided:"با راهنمایی",review:"نیاز به مرور"};
  const desk = document.createElement("section");
  desk.className = "teacher-work";
  desk.setAttribute("aria-label","تمرین و تکلیف ژلی");
  root.append(desk);
  let practice = null, homework = null, current = null, round = 0, skill = 0, locked = false, volatile = false, onBoard = false;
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
  function task(kind,chosen,count = 2) {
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
        assignment:engine.newAssignment(),submissions:previous?.submissions || []};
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
        return Promise.resolve(task("homework",q.skill,outcome === "independent" ? 2 : 3)).then(() => true);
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
    target.append(node("h2","تکلیف گفت‌وگو با ژلی"),node("p",summary()));
    if (!homework.assignment.submitted) {
      const a = node("a",homework.phase === "done" ? "تحویل تکلیف" : "ادامهٔ تکلیف با ژلی");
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
    desk.replaceChildren(toolbar);
    const s = activeState();
    if (s && !onBoard) {
      const pane = node("div");
      pane.className = "teacher-work-sheet";
      const isHomework = current === "homework";
      pane.append(node("strong",isHomework ? "تکلیف من" : "تمرین با ژلی"));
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
        pane.append(node("small","جوابت را در کادر پیام پایین بفرست."),button("یک سرنخ",() => handle("",true)));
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
  function accepts(text) {
    const s = activeState(), q = s && engine.question(s);
    return !onBoard && q && engine.readAnswer(q,text);
  }
  return {task,handle,board,guidance,accepts,localRequest,
    setLocked(value){locked=value;draw();},showBoard(value){onBoard=value;draw();}};
}
