"use strict";
(() => {
  const get = id => document.getElementById(id);
  const outcomes = { independent: "مستقل", guided: "با راهنمایی", review: "برای مرور" };
  let mode = "practice", round = 0, state;
  function start() {
    state = { ...tutorEngine.initial(), phase: mode, round };
    const q = tutorEngine.question(state);
    get("problem-title").textContent = q.prompt;
    const bar = get("sample-bar");
    bar.replaceChildren();
    bar.setAttribute("aria-label", q.bar.count.toLocaleString("fa") + " قسمت مساوی، " + q.bar.lit.toLocaleString("fa") + " قسمت رنگی");
    for (let i = 0; i < q.bar.count; i++) {
      const part = document.createElement("i");
      if (i < q.bar.lit) part.className = "lit";
      bar.append(part);
    }
    get("lab-reply").textContent = mode === "practice" ? "از روی نوار یک کسر بنویس. اگر به راهنمایی نیاز داشتی، از من سرنخ بگیر." : "این بار خودت امتحان کن. جواب این سؤال را بدون سرنخ بررسی می‌کنم.";
    get("lab-result").textContent = "";
    get("lab-answer").value = "";
    get("lab-form").hidden = false;
    get("lab-hint").hidden = mode !== "practice";
    get("lab-next").hidden = true;
  }
  function apply(result) {
    state = result.state;
    get("lab-reply").textContent = result.text;
    const last = state.results.at(-1);
    if (last) {
      get("lab-result").textContent = "نتیجه‌ی این پاسخ: " + outcomes[last.outcome];
      get("lab-form").hidden = true;
      get("lab-hint").hidden = true;
      get("lab-next").hidden = false;
      get("lab-next").focus({preventScroll:true});
    }
  }
  document.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => {
    mode = b.dataset.mode;
    document.querySelectorAll("[data-mode]").forEach(item => item.setAttribute("aria-pressed", String(item === b)));
    start();
  });
  get("lab-form").onsubmit = e => { e.preventDefault(); apply(tutorEngine.say(state, get("lab-answer").value)); };
  get("lab-hint").onclick = () => apply(tutorEngine.command(state, "hint"));
  get("lab-next").onclick = () => { round++; start(); get("lab-answer").focus(); };
  start();
})();
