"use strict";
(() => {
  const get = id => document.getElementById(id);
  const chat = document.querySelector("[data-conversation]");
  const outcomes = { independent: "مستقل", guided: "با راهنمایی", review: "برای مرور" };
  let mode = "practice", round = 0, skill = 0, state, board;
  function updateChat() {
    chat.dispatchEvent(new CustomEvent("teacher-board",{detail:board}));
    chat.dispatchEvent(new CustomEvent("teacher-exam",{detail:mode === "assessment" && !state.results.length}));
  }
  function start() {
    state = tutorEngine.labState(mode,skill,round);
    const q = tutorEngine.question(state);
    board = mode === "practice" ? {skill,round,description:tutorEngine.describeQuestion(q)} : null;
    updateChat();
    get("problem-title").textContent = q.prompt;
    const bar = get("sample-bar");
    bar.replaceChildren();
    if(q.expression){
      bar.removeAttribute("role");bar.removeAttribute("aria-label");bar.textContent=q.expression.join(" ");
    }else{
      bar.setAttribute("role","img");
      bar.setAttribute("aria-label", q.bar.count.toLocaleString("fa") + " قسمت مساوی، " + q.bar.lit.toLocaleString("fa") + " قسمت رنگی");
    }
    for (let i = 0; i < (q.bar?.count || 0); i++) {
      const part = document.createElement("i");
      if (i < q.bar.lit) part.className = "lit";
      bar.append(part);
    }
    get("lab-reply").textContent = mode === "practice" ? "مسئله را امتحان کن. اگر به راهنمایی نیاز داشتی، از من سرنخ بگیر." : "این بار خودت امتحان کن. جواب این سؤال را بدون سرنخ بررسی می‌کنم.";
    get("lab-result").textContent = "";
    get("lab-answer").value = "";
    get("lab-form").hidden = false;
    get("lab-hint").hidden = mode !== "practice";
    get("lab-next").hidden = true;
    const livePractice = mode === "practice" && chat.dataset.live === "true";
    get("lab-answer-label").textContent = livePractice ? "جواب یا سؤالت از استاد رضایی" : "جواب تو";
    get("lab-help-note").hidden = !livePractice;
    get("lab-submit").textContent = livePractice ? "بفرست" : "بررسی جواب";
  }
  function apply(result) {
    state = result.state;
    get("lab-reply").textContent = result.text;
    const last = state.results.at(-1);
    if (last) {
      board = null;
      updateChat();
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
  chat.addEventListener("teacher-guidance", e => {
    if (board && e.detail === board) state = {...state,aided:true};
  });
  get("lab-form").onsubmit = e => {
    e.preventDefault();
    const text = get("lab-answer").value.trim();
    if (board && /\p{L}/u.test(text) && !tutorEngine.readAnswer(tutorEngine.question(state),text)) {
      const request = {text,transferred:false};
      const event = new CustomEvent("teacher-question",{cancelable:true,detail:request});
      if (!chat.dispatchEvent(event)) {
        if (request.transferred) get("lab-answer").value = "";
        return;
      }
    }
    apply(tutorEngine.say(state,text));
  };
  get("lab-skill").onchange=e=>{skill=Number(e.target.value);round=0;start();};
  get("lab-hint").onclick = () => apply(tutorEngine.command(state,"hint"));
  get("lab-next").onclick = () => { round = (round+1)%10001; start(); get("lab-answer").focus(); };
  start();
})();
