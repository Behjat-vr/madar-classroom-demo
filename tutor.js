"use strict";
(() => {
  const engine = tutorEngine;
  const element = id => document.getElementById(id);
  const input = element("tutor-input");
  const askToggle = element("tutor-ask");
  const onlinePhases = new Set(["lesson","practice","homework","done"]);
  const key = "madar.tutor.v1";
  let modelReady = false, asking = false, waiting = false;
  let history = [];
  let replySource = "موتور درس";
  let state = engine.initial();
  let message = "سلام، من استاد رضایی‌ام! اول چند سؤال کوتاه می‌پرسم تا بفهمم از کجا شروع کنیم. با سرعت خودت پیش برو.";
  try {
    const raw = JSON.parse(localStorage.getItem(key));
    state = engine.restore(raw);
    if (state.results.length) message = "خوش برگشتی! از همان جایی که ماندیم ادامه می‌دهیم.";
    if (state.assignment && !raw?.assignment) localStorage.setItem(key,JSON.stringify(state));
  } catch { /* The session can still run when storage is unavailable. */ }

  function composer() {
    const allowed = modelReady && onlinePhases.has(state.phase);
    if (!allowed) asking = false;
    askToggle.hidden = !allowed;
    askToggle.disabled = waiting;
    askToggle.setAttribute("aria-pressed",asking);
    element("tutor-input-label").textContent = asking ? "سؤالت از استاد رضایی" : "جواب یا سؤال تو";
    element("tutor-model-note").hidden = !asking;
    input.maxLength = asking ? 400 : 160;
    input.placeholder = asking ? "مثلاً «با یک مثال دیگر توضیح بده»" : "جوابت را با عدد یا کلمه بنویس";
    input.readOnly = waiting;
    element("tutor-send").disabled = waiting;
    for (const control of document.querySelectorAll("#tutor-activity button,#tutor-actions button")) control.disabled = waiting;
  }
  function showMessage() {
    element("jelly-message").replaceChildren(node("strong","استاد رضایی · " + replySource),node("p",message));
  }

  function node(tag,text,className) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function button(text,action,className) {
    const el = node("button",text,className);
    el.type = "button";
    el.dataset.tutor = action;
    return el;
  }
  function link(text,target,className) {
    const el = node("a",text,className);
    el.href = "#" + target;
    return el;
  }
  const assignmentDate = new Intl.DateTimeFormat("fa-IR-u-ca-persian",{
    timeZone:"Asia/Tehran",year:"numeric",month:"long",day:"numeric",hour:"2-digit",minute:"2-digit"
  });
  const outcomeLabels = {independent:"مستقل",guided:"با راهنمایی",review:"برای مرور"};
  function feedbackFor(submission) {
    const card = node("details",null,"card homework-feedback");
    const late = submission.submitted > submission.due;
    const caption = submission.revision ? "تحویل دوباره" : "تحویل تکلیف";
    card.append(node("summary",caption + " · " + assignmentDate.format(submission.submitted) + (late ? " · بعد از مهلت" : "")));
    const list = node("ul",null,"skill-report");
    for (const outcome of submission.outcomes) {
      const skill = engine.skills[outcome.skill];
      const line = node("li");
      const text = outcome.outcome === "independent" ? "این تمرین را بدون کمک حل کردی." :
        outcome.outcome === "guided" ? "برای مرور، یک نمونهٔ دیگر را خودت حل کن. " + skill.hint : skill.hint;
      line.append(node("strong",skill.name + " · " + outcomeLabels[outcome.outcome]),node("span",text));
      list.append(line);
    }
    card.append(list);
    return card;
  }
  function drawHomework() {
    const content = element("homework-content");
    const card = node("section",null,"card homework-card");
    content.replaceChildren(card);
    const a = state.assignment;
    if (!a) {
      card.classList.add("session-homework-empty");
      const title = state.submissions.length ? "تکلیف جدیدی نداری" : "هنوز تکلیف نداری";
      card.append(node("h2",title),node("p","سنجش پایانی را در جلسهٔ خصوصی انجام بده تا استاد رضایی تمرین بعدی را برایت انتخاب کند."),link("رفتن به جلسهٔ استاد رضایی","tutor","primary"));
    } else {
      const completed = state.results.filter(r => r.phase === "homework").length;
      const ready = state.phase === "done";
      const late = !a.submitted && Date.now() > a.due;
      const status = a.submitted ? "تحویل شد" : ready ? "آمادهٔ تحویل" : completed ? "در حال انجام" : "آمادهٔ شروع";
      card.append(node("span",status,"step-counter"),node("h2",a.revision ? "تمرین دوبارهٔ کسرها" : "تکلیف کسرها"),
        node("p",fa(completed) + " از " + fa(state.homework.length) + " تمرین بررسی شد"),
        node("p","مهلت تحویل به وقت تهران · " + assignmentDate.format(a.due),"homework-due"));
      if (late) card.append(node("p","مهلت گذشته است. همچنان می‌توانی تکلیف را تحویل بدهی.","homework-late"));
      const list = node("ul",null,"skill-report");
      for (const id of state.homework) list.append(node("li",engine.skills[id].name));
      card.append(list);
      const actions = node("div",null,"tutor-actions");
      if (!a.submitted) {
        actions.append(ready ? button("تحویل تکلیف","submit-homework","primary") :
          link(completed ? "ادامهٔ تکلیف" : "شروع تکلیف","tutor","primary"));
        if (!a.extended) actions.append(button("دو روز وقت بیشتر","extend-homework","secondary"));
      } else {
        if (!a.revision) actions.append(button("یک بار دیگر تمرین کنم","retry-homework","secondary"));
        actions.append(link("بازگشت به جلسهٔ استاد رضایی","tutor","hint"));
      }
      for (const control of actions.querySelectorAll("button")) control.disabled = waiting;
      card.append(actions);
    }
    if (state.submissions.length) {
      const results = node("section",null,"homework-history");
      results.append(node("h2","تحویل‌ها و بازخورد استاد رضایی"));
      const past = state.submissions.slice().reverse().map(feedbackFor);
      past[0].open = true;
      results.append(...past);
      content.append(results);
    }
  }
  function report() {
    const el = element("tutor-report");
    if (!state.results.length) {
      el.replaceChildren(node("p","بعد از اولین پاسخ، پیشرفتت اینجا دیده می‌شود."));
      return;
    }
    const list = node("ul",null,"skill-report");
    for (const [i,skill] of engine.skills.entries()) {
      const seen = state.results.filter(r => r.skill === i);
      const best = ["homework","assessment","practice","diagnosis"].find(phase => seen.some(r => r.phase === phase));
      const last = seen.filter(r => r.phase === best).at(-1);
      const assessed = seen.find(r => r.phase === "assessment");
      const item = node("li");
      item.append(node("strong",skill.name),node("span",last ? outcomeLabels[last.outcome] + " · " + engine.labels[last.phase] : "در انتظار تمرین"));
      if (assessed && best === "homework") item.append(node("span","سنجش پایانی · " + outcomeLabels[assessed.outcome]));
      list.append(item);
    }
    const total = state.results.filter(r => r.phase === "assessment");
    el.replaceChildren(list);
    if (total.length) el.append(node("p","سنجش پایانی · " + fa(total.filter(r => r.outcome === "independent").length) + " پاسخ مستقل از " + fa(total.length) + " سؤال بررسی‌شده","test-score"));
  }
  function plan() {
    const list = element("tutor-plan");
    const index = engine.modes.indexOf(state.phase);
    list.replaceChildren(...engine.modes.map((phase,i) => {
      const item = node("li", null, i === index ? "active" : i < index ? "past" : "");
      const mark = node("span",i < index ? "✓" : fa(i+1));
      mark.setAttribute("aria-hidden","true");
      item.append(mark,node("strong",engine.labels[phase]));
      if (i === index) item.setAttribute("aria-current","step");
      if (i < index) item.append(node("small","گذشته","sr-only"));
      return item;
    }));
    const adaptive = state.phase !== "diagnosis";
    const text = adaptive ? "ترتیب آموزش · " + state.order.map(i => engine.skills[i].name).join("، ") : "ترتیب درس‌ها بعد از سنجش مشخص می‌شود.";
    element("tutor-order").textContent = text;
  }
  function exercise(q,activity,actions) {
    activity.append(node("p",engine.skills[q.skill].name,"tutor-topic"),node("h3",q.prompt));
    if (q.bar) {
      const bar = node("div",null,"teaching-bar");
      bar.setAttribute("role","img");
      bar.setAttribute("aria-label","نواری با " + fa(q.bar.count) + " قسمت مساوی، شامل " + fa(q.bar.lit) + " قسمت رنگی علامت‌دار");
      for (let i=0;i<q.bar.count;i++) bar.append(node("span",i < q.bar.lit ? "✦" : "–",i < q.bar.lit ? "lit" : ""));
      activity.append(bar);
    }
    if (q.expression) {
      const expr = node("div",null,"tutor-expression");
      expr.dir = "ltr";
      for (const part of q.expression) {
        const fraction = part.split("/");
        const term = node("span",fraction.length === 1 ? part : null,fraction.length === 1 ? "operator" : "fraction");
        if (fraction.length === 2) {
          const [top,bottom] = fraction.map(digit => node("span",digit));
          term.append(top,bottom);
          term.setAttribute("role","img");
          term.setAttribute("aria-label",fraction[0] + " روی " + fraction[1]);
        }
        expr.append(term);
      }
      activity.append(expr);
    }
    if (q.choices) {
      const choices = node("div",null,"tutor-options");
      for (const [i,choice] of q.choices.entries()) choices.append(button(choice,"choice-"+i,"secondary"));
      choices.append(button("برابر","choice-equal","secondary"));
      activity.append(choices);
    }
    if (state.phase === "practice" || state.phase === "homework") actions.append(button("یک سرنخ می‌خواهم","hint","hint"));
    actions.append(button("بگذار برای مرور","skip","hint"));
  }
  function draw() {
    document.querySelector("[data-conversation]")?.dispatchEvent(new CustomEvent("teacher-exam",{detail:state.phase==="assessment" || (state.phase==="diagnosis" && state.position>0)}));
    const q = engine.question(state);
    element("tutor-phase").textContent = engine.labels[state.phase];
    showMessage();
    const activity = element("tutor-activity"), actions = element("tutor-actions");
    activity.replaceChildren();
    actions.replaceChildren();
    if (q) exercise(q,activity,actions);
    if (state.phase === "homework") actions.append(link("ذخیره و برگشت به تکلیف‌ها","homework","secondary"));
    if (state.phase === "lesson") {
      const skill = engine.skills[engine.topic(state)];
      activity.append(node("h3",skill.name),node("p",skill.lesson),node("p",skill.example,"tutor-example"));
      actions.append(button("تمرین را شروع کنیم","practice","primary"));
    }
    if (state.phase === "done") {
      const pending = state.homework.some(skill => state.results.some(r => r.phase === "homework" && r.skill === skill && r.outcome === "review"));
      const toSubmit = state.assignment && !state.assignment.submitted;
      activity.append(node("h3",toSubmit ? "تکلیفت آمادهٔ تحویل است" : "جلسه‌ات به پایان رسید"),node("p",toSubmit ?
        "به تکلیف‌ها برو و «تحویل تکلیف» را بزن تا بازخوردت ثبت شود." : pending ?
        "در گزارش می‌بینی کدام مهارت‌ها به مرور نیاز دارند. برای مرور می‌توانی پیشنهاد تمرین با بزرگ‌تر را هم ببینی." :
        "سنجش و تکلیف این جلسه تمام شد. گزارش را ببین و هر وقت خواستی با مثال‌های تازه مرور کن."));
      if (state.assignment) actions.append(link(toSubmit ? "رفتن به تحویل تکلیف" : "دیدن بازخورد تکلیف","homework","primary"));
      if (!toSubmit) actions.append(button("شروع جلسهٔ تازه","restart","secondary"));
    }
    report();
    plan();
    drawHomework();
    composer();
  }
  function commit(result) {
    replySource = result.source || "موتور درس";
    const assigned = state.phase === "assessment" && result.state.phase === "homework";
    message = result.text + (assigned ? " بر اساس سنجش، تمرین‌هایت را در بخش تکلیف‌ها گذاشتم." : "");
    if (result.state !== state) {
      state = result.state;
      try { localStorage.setItem(key, JSON.stringify(state)); }
      catch {
        const status = element("save-status");
        status.hidden = false;
        status.textContent = "استاد رضایی در این صفحه کار می‌کند. مرورگر اجازهٔ ذخیرهٔ جلسه برای دفعهٔ بعد را نداد.";
      }
    }
    draw();
  }
  async function askModel(text) {
    const requestState = state;
    waiting = true;
    replySource = "در انتظار مدل";
    message = "دارم به سؤالت فکر می‌کنم…";
    showMessage();
    composer();
    let result;
    try {
      const relevance = engine.question(state)?.skill ?? (state.phase === "lesson" ? engine.topic(state) : state.homework[0]) ?? 0;
      const response = await fetch("/api/tutor/ask", {
        method:"POST", headers:{"Content-Type":"application/json"},
        signal:AbortSignal.timeout(20_000),
        body:JSON.stringify({text,phase:state.phase,skill:relevance,history})
      });
      const body = await response.json();
      if (state !== requestState) return;
      if(body.error==="independent-assessment"){
        result={state,text:"در حساب مدرسه‌ی تو سنجش مستقل کارگاه باز است. ابتدا آن مسئله را تکمیل کن."};
      } else if (body.error === "personal-info") {
        result = {state,text:"سؤالت را دوباره بنویس و شماره، ایمیل یا لینک را از آن بردار."};
      } else {
        if (!response.ok || typeof body.reply?.text !== "string") throw new Error("model-unavailable");
        history = [...history,{role:"user",text},{role:"assistant",text:body.reply.text}].slice(-4);
        const helps = ["explain","example","hint"].includes(body.reply.move);
        const source={"lesson-card":"کارت آموزشی","adult-support":"راهنمای بزرگسال","local-guide":"راهنمای محلی"}[body.source] || "سرویس گفت‌وگو";
        result = {state:helps && engine.question(state) ? {...state,aided:true} : state,text:body.reply.text,source};
      }
    } catch {
      const canGuide = state.phase === "lesson" || !!engine.question(state);
      const local = canGuide ? engine.command(state,"hint") : {state,text:"می‌توانی گزارش را ببینی یا جلسهٔ تازه‌ای شروع کنی."};
      result = {...local,source:"راهنمای محلی",text:"الان جواب آنلاین در دسترس نیست. " + local.text};
    } finally {
      waiting = false;
      asking = false;
      if (state === requestState) commit(result);
      else draw();
    }
  }
  element("tutor-form").addEventListener("submit",event => {
    event.preventDefault();
    if (waiting) return;
    const text = input.value.trim();
    input.value = "";
    if (asking && text && onlinePhases.has(state.phase)) void askModel(text);
    else commit(engine.say(state,text));
    input.focus({preventScroll:true});
  });
  askToggle.addEventListener("click",() => {
    asking = !asking;
    composer();
    input.focus({preventScroll:true});
  });
  element("homework-view").addEventListener("click",event => {
    const action = event.target.closest("[data-tutor]")?.dataset.tutor;
    if (!action || waiting) return;
    commit(engine.command(state,action));
    element("homework-status").textContent = message;
    if (action === "retry-homework") location.hash = "tutor";
    else element("homework-title").focus({preventScroll:true});
  });
  window.addEventListener("hashchange",() => {
    if (location.hash === "#homework") drawHomework();
  });
  window.addEventListener("storage",event => {
    if (event.key !== key) return;
    try { state = engine.restore(JSON.parse(event.newValue)); }
    catch { return; }
    history = [];
    replySource = "موتور درس";
    message = "پیشرفت جلسه از پنجرهٔ دیگر به‌روز شد.";
    draw();
  });
  element("tutor-view").addEventListener("click",event => {
    const trigger = event.target.closest("[data-tutor]");
    if (!trigger) return;
    const action = trigger.dataset.tutor;
    const q = engine.question(state);
    if (action === "adult") {
      const skill = q?.skill ?? (state.phase === "done" ? state.homework[0] : engine.topic(state)) ?? 0;
      element("tutor-adult-text").textContent = engine.skills[skill].adult + " می‌توانی این پیشنهاد را به یک بزرگ‌تر نشان بدهی.";
      element("tutor-adult").showModal();
      return;
    }
    if (waiting) return;
    asking = false;
    if (action === "restart") history = [];
    if (action.startsWith("choice-") && q?.choices) {
      const id = action.slice(7);
      commit(engine.say(state,id === "equal" ? "برابر" : q.choices[Number(id)]));
    } else commit(engine.command(state,action));
    input.focus({preventScroll:true});
  });
  draw();
  if (!document.body.dataset.staticDemo && ["http:", "https:"].includes(location.protocol)) {
    fetch("/api/tutor/status", {cache:"no-store",signal:AbortSignal.timeout(3500)})
      .then(response => response.ok ? response.json() : null)
      .then(body => {
        modelReady = body?.configured === true;
        if (modelReady) element("tutor-connection").textContent = "اتصال مدل پیکربندی شده";
        composer();
      }).catch(() => {});
  }
})();
