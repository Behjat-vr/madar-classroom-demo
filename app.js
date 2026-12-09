"use strict";
const storageKey = "madar.fractions.v1";
const byId = id => document.getElementById(id);
const emptyRecord = () => ({selected:null, checked:null, hints:0, tries:0});
const fresh = () => ({step:0, records:stages.map(emptyRecord), learned:stages.map(() => false)});
let storageFailed = false;

function restore() {
  const clean = fresh();
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey));
    if (!raw || !Array.isArray(raw.records)) return clean;
    const validChoice = v => Number.isInteger(v) && v >= 0 && v < 3;
    for (let i = 0; i < stages.length; i++) {
      clean.learned[i] = raw.learned?.[i] === true;
    }
    for (let i = 0; i < stages.length; i++) {
      const rec = raw.records[i] || {};
      const checked = validChoice(rec.checked) ? rec.checked : null;
      clean.records[i] = {
        selected:checked === stages[i].correct ? checked : validChoice(rec.selected) ? rec.selected : null,
        checked, hints:Number.isInteger(rec.hints) ? Math.min(2, Math.max(0,rec.hints)) : 0,
        tries:Number.isInteger(rec.tries) ? Math.max(0,rec.tries) : 0
      };
      clean.step = i;
      if (checked !== stages[i].correct) break;
      clean.learned[i] = true;
      if (!Number.isInteger(raw.step) || raw.step <= i) break;
      clean.step = i + 1;
    }
  } catch { /* An empty or incompatible save starts a fresh class. */ }
  return clean;
}
let session = restore();
function currentPage() {
  const requested = location.hash.slice(1);
  return ["journal", "tutor", "homework"].includes(requested) ? requested : "class";
}
let page = currentPage();

function save() {
  try { localStorage.setItem(storageKey, JSON.stringify(session)); }
  catch {
    if (!storageFailed) {
      storageFailed = true;
      byId("save-status").hidden = false;
      byId("save-status").textContent = "کلاس در این پنجره کار می‌کند. مرورگر اجازهٔ ذخیرهٔ پیشرفت برای دفعهٔ بعد را نداد.";
    }
  }
}
const current = () => stages[session.step];
const record = () => session.records[session.step];
const passed = i => session.records[i].checked === stages[i].correct;
const earned = () => session.learned.filter(Boolean).length;
const studentButton = (action,label,symbol,secondary=false) => '<button class="' + (secondary ? 'secondary' : 'primary') + '" data-action="' + action + '">' + label + icon(symbol) + '</button>';

function updateChrome() {
  const done = session.records.filter((_,i) => passed(i)).length;
  byId("header-stars").textContent = fa(earned()) + " ستاره";
  byId("progress-number").textContent = fa(done) + " از ۳";
  byId("progress").setAttribute("aria-valuenow",done);
  byId("progress").firstElementChild.style.width = (done / 3 * 100) + "%";
  byId("step-counter").textContent = session.step < 3 ? "تمرین " + fa(session.step+1) + " از ۳" : "پایان مأموریت";
  byId("route-list").innerHTML = stages.map((stage,i) => {
    const active = session.step === i;
    const solved = passed(i);
    const flag = solved ? '<span class="sr-only">کامل شده</span>' : active ? '<span class="here">اینجایی</span>' : '';
    return '<li class="' + (solved ? 'solved' : active ? 'current' : 'upcoming') + '"' + (active ? ' aria-current="step"' : '') + '><span class="route-bubble">' + icon(solved ? 'check' : stage.symbol) + '</span><span class="station-text"><strong>' + stage.title + '</strong><small>' + stage.skill + '</small></span>' + flag + '</li>';
  }).join("");
  for (const item of ["class","journal","tutor","homework"]) {
    byId(item + "-view").hidden = page !== item;
    const link = byId("nav-" + item);
    if (page === item) link.setAttribute("aria-current","page");
    else link.removeAttribute("aria-current");
  }
}

function option(text,index,rec,solved) {
  const fraction = fractionNames[text];
  const shown = fraction ? '<span class="fraction" aria-hidden="true"><span>' + fa(text[0]) + '</span><span>' + fa(text[2]) + '</span></span><span class="sr-only">' + fraction + '</span>' : text;
  return '<label class="choice' + (solved && index === rec.selected ? ' correct' : '') + '"><input type="radio" name="answer" value="' + index + '"' + (rec.selected === index ? ' checked' : '') + (solved ? ' disabled' : '') + '><span class="radio-mark" aria-hidden="true"></span>' + shown + '</label>';
}
function feedback(stage,rec) {
  if (rec.checked === null || rec.checked !== rec.selected) return "";
  const success = rec.checked === stage.correct;
  return '<div class="feedback ' + (success ? 'positive' : 'retry') + '" id="feedback" tabindex="-1">' + icon(success ? "check" : "bulb") + '<div><strong>' + (success ? "درست پیدا کردی!" : "بیا دوباره نگاه کنیم.") + '</strong><p>' + (success ? stage.takeaway : stage.feedback[rec.checked]) + '</p></div></div>';
}
function drawExercise() {
  const stage = current();
  if (!stage) {
    byId("exercise").innerHTML = '<div class="result"><div class="result-icon">' + icon("star") + '</div><h3 tabindex="-1" id="exercise-title">مأموریت را کامل کردی!</h3><p>صفحهٔ خورشیدی را خواندی، سوخت را اندازه گرفتی و باتری پُرتر را پیدا کردی. سه کشف تو در دفترت ثبت شده‌اند.</p><div class="result-actions">' + studentButton("journal","دیدن دفتر اکتشاف","book") + studentButton("replay","تمرین دوباره","repeat",true) + '</div></div>';
    return;
  }
  const rec = record();
  const solved = passed(session.step);
  const assistant = '<div class="teacher"><img src="assets/rezai/' + (solved ? "celebrate" : rec.checked !== null ? "explain" : "read") + '.webp" alt="" width="42" height="42"><div><strong>استاد رضایی</strong><span class="teacher-role">معلم خصوصی تو</span><p>' + stage.teaching + '</p></div></div>';
  const choices = stage.choices.map((choice,i) => option(choice,i,rec,solved)).join("");
  let action = '<button class="primary" data-action="check"' + (rec.selected === null || rec.selected === rec.checked ? ' disabled' : '') + '>بررسی پاسخ' + icon("left") + '</button>';
  if (solved) action = studentButton("next",session.step === 2 ? "پایان مأموریت" : "ایستگاه بعدی","left");
  const hintAction = solved ? "" : '<button class="hint" data-action="hint" ' + (rec.hints >= 2 ? "disabled" : "") + '>' + icon("bulb") + (rec.hints === 1 ? 'سرنخ دوم' : rec.hints === 2 ? 'هر دو سرنخ را دیدی' : 'یک سرنخ می‌خواهم') + '</button>';
  const hints = rec.hints && !solved ? '<div class="hint-box" id="hints" tabindex="-1"><strong>سرنخ استاد رضایی</strong><ul>' + stage.hints.slice(0,rec.hints).map(h => '<li>' + h + '</li>').join("") + '</ul></div>' : '';
  const highlight=rec.checked===null || solved ? "" :
    (session.step===0 && rec.checked===2) || (session.step===1 && rec.checked===1) ? " guide-all" : " guide-lit";
  byId("exercise").innerHTML = '<div class="exercise-body">'  + assistant + '<h3 id="exercise-title" tabindex="-1">' + stage.question + '</h3><div class="diagram-frame'+highlight+'">' + lessonDiagram(session.step) + '</div><fieldset class="choices"><legend class="sr-only">' + stage.question + '</legend>' + choices + '</fieldset>' + hints + feedback(stage,rec) + '</div><div class="exercise-actions">' + action + hintAction + '</div>';
}
function drawJournal() {
  const notes = stages.flatMap((stage,i) => session.learned[i] ? ['<li><span class="note-icon">' + icon(stage.symbol) + '</span><div><h3>' + stage.title + '</h3><p>' + stage.takeaway + '</p></div></li>'] : []);
  const body = notes.length ? '<ul class="notes">' + notes.join("") + '</ul>' : '<div class="empty-note"><i>' + icon("spark") + '</i><h2>اولین کشف تو اینجا ثبت می‌شود</h2><p>تمرین صفحهٔ خورشیدی را حل کن تا توضیح استاد رضایی در دفترت بماند.</p></div>';
  byId("journal-content").innerHTML = body + '<div class="journal-actions">' + studentButton("class","بازگشت به کلاس","left") + '</div>';
}
function render() { updateChrome(); drawExercise(); drawJournal(); }
function focusById(id) { byId(id)?.focus({preventScroll:true}); byId(id)?.scrollIntoView({block:"nearest"}); }
function changePage() {
  page = currentPage();
  render();
  if (page === "journal") focusById("journal-title");
  else if (page === "tutor" || page === "homework") focusById(page + "-title");
  else { byId("main").focus({preventScroll:true}); window.scrollTo(0,0); }
}
window.addEventListener("hashchange",changePage);
document.addEventListener("change",e => {
  if (e.target.name !== "answer" || !current() || passed(session.step)) return;
  record().selected = Number(e.target.value);
  byId("feedback")?.remove();
  const check = document.querySelector('[data-action="check"]');
  check.disabled = record().selected === record().checked;
  if (check.disabled) { drawExercise(); document.querySelector('input[name="answer"]:checked')?.focus(); }
  save();
});

function openDialog(type) {
  const example = type === "example";
  byId("dialog-title").textContent = example ? "یک چهارم را ببین" : "چطور با استاد رضایی درس بخوانم؟";
  byId("dialog-body").innerHTML = example ?
    '<div class="example-strip" role="img" aria-label="یک نوار به چهار قسمت مساوی تقسیم شده و یک قسمت ستاره دارد"><span>★</span><span></span><span></span><span></span></div><p>این نوار <strong>۴ قسمت مساوی</strong> دارد. <strong>۱ قسمت</strong> ستاره دارد. پس یک چهارم نوار ستاره‌دار است.</p><p>تعداد همهٔ قسمت‌های مساوی پایین خط کسر می‌آید. تعداد قسمت‌هایی که انتخاب کرده‌ایم بالای خط می‌آید.</p>' + studentButton("close","فهمیدم، برگردیم","left") :
    '<ol class="help-list"><li>به توضیح استاد رضایی و تصویر نگاه کن.</li><li>یک جواب انتخاب کن و «بررسی پاسخ» را بزن.</li><li>هر وقت خواستی سرنخ بگیر یا کارت یادگیری را باز کن.</li></ol><p class="small-note">پیشرفت روی همین مرورگر ذخیره می‌شود. استاد رضایی در این درس راهنمایی‌های از پیش نوشته‌شده دارد.</p>' + studentButton("close","برگشت به کلاس","left");
  byId("dialog").showModal();
}
document.addEventListener("click",e => {
  const control = e.target.closest("button[data-action]");
  if (!control || control.disabled) return;
  const action = control.dataset.action;
  if (action === "help" || action === "example") { openDialog(action); return; }
  if (action === "close") { byId("dialog").close(); return; }
  if (action === "class" || action === "journal") { location.hash = action; return; }
  if (action === "replay" && session.step === stages.length) {
    session = {...fresh(), learned:[...session.learned]};
    save(); render(); focusById("exercise-title"); return;
  }
  if (!current()) return;
  let target, recovered=false;
  if (action === "check" && !passed(session.step) && record().selected !== null) {
    record().checked = record().selected;
    record().tries++;
    if (passed(session.step)) {
      session.learned[session.step] = true;
      recovered=record().tries>1;
    }
    target = "feedback";
  } else if (action === "next" && passed(session.step)) {
    session.step++;
    target = "exercise-title";
  } else if (action === "hint" && !passed(session.step) && record().hints < 2) {
    record().hints++;
    target = "hints";
  } else return;
  save(); render();
  if(recovered){
    const feedback=byId("feedback");
    feedback.querySelector("strong").textContent="آفرین، این بار درست پیدا کردی!";
    const burst=document.createElement("span");
    burst.className="retry-sparkles";burst.setAttribute("aria-hidden","true");
    for(let i=0;i<6;i++){
      const spark=document.createElement("i");spark.textContent="✦";spark.style.setProperty("--angle",i*60+"deg");burst.append(spark);
    }
    feedback.append(burst);
  }
  focusById(target);
});
render();
