"use strict";
const byId = id => document.getElementById(id);
const demo = document.body.hasAttribute("data-static-demo");
const account = byId("account");
const birthday = byId("birthday");
const fields = account.elements;
const today = schoolBirthMonth();
let role;
let birthMonth;
const roles = {student:"دانش‌آموز",parent:"خانواده",teacher:"معلم"};
const months = "فروردین اردیبهشت خرداد تیر مرداد شهریور مهر آبان آذر دی بهمن اسفند".split(" ");
months.forEach((month,index)=>birthday.elements.month.add(new Option(month,index+1)));
for (let year = Math.floor(today/12); year >= Math.floor(today/12)-110; year--) {
  birthday.elements.year.add(new Option(year.toLocaleString("fa",{useGrouping:false}),year));
}
function show(step) {
  for (const name of ["roles","birthday","account","school"]) byId(name).hidden = step !== name;
  document.body.classList.toggle("account",step==="account");
  const title = byId(step).querySelector("h1,h2");
  title.tabIndex = -1;
  title.focus({preventScroll:true});
  window.scrollTo(0,0);
}
function credentials() {
  account.querySelector("h2").textContent = "ثبت‌نام " + roles[role];
  const guardian = role === "student" && today - birthMonth < 156;
  byId("guardian").hidden = fields.guardianEmail.disabled = !guardian;
  fields.guardianEmail.required = guardian;
  if (!guardian) fields.guardianEmail.value = "";
  byId("message").textContent = "";
  show("account");
}
for (const button of document.querySelectorAll("[data-role]")) {
  button.onclick = () => {
    role = button.dataset.role;
    birthMonth = undefined;
    if (role === "school") show("school");
    else if (role === "student") show("birthday");
    else credentials();
  };
}
for (const button of document.querySelectorAll(".back")) {
  button.onclick = () => {
    if (button.form === account && role === "student") return show("birthday");
    account.reset();
    setVisible(false);
    show("roles");
  };
}
birthday.oninput = () => birthday.elements.month.setCustomValidity("");
birthday.onsubmit = event => {
  event.preventDefault();
  birthMonth = Number(birthday.elements.year.value)*12 + Number(birthday.elements.month.value)-1;
  if (birthMonth > today) {
    birthday.elements.month.setCustomValidity("ماه تولد نمی‌تواند در آینده باشد.");
    return birthday.reportValidity();
  }
  credentials();
};
for (const link of document.querySelectorAll("[data-info]")) {
  link.onclick = () => byId(link.dataset.info).showModal();
}
function setVisible(visible) {
  fields.password.type = visible ? "text" : "password";
  byId("reveal").textContent = visible ? "پنهان" : "نمایش";
  byId("reveal").setAttribute("aria-pressed",String(visible));
}
byId("reveal").onclick = () => setVisible(fields.password.type==="password");
const submit = account.querySelector(".primary");
if (demo) {
  byId("login").innerHTML = 'نسخهٔ نمایشی · <a href="panel.html">مشاهدهٔ پنل‌ها</a>';
  byId("invite").hidden = fields.inviteCode.disabled = true;
  submit.textContent = "مشاهدهٔ پنل نمونه";
  account.querySelector("h2").insertAdjacentHTML("afterend","<p>این فرم نمایشی است. فقط اطلاعات ساختگی وارد کن. حساب واقعی در سرور مدرسه ساخته می‌شود.</p>");
}
const errors = {
  "invalid-invite":"کد دعوت معتبر نیست یا قبلاً استفاده شده است.",
  "invite-role":"این کد برای نقش دیگری است. نقش یا کد را بررسی کن.",
  "username-taken":"این نام کاربری قبلاً انتخاب شده است.",
  "username-format":"نام کاربری را با حرف انگلیسی یا عدد شروع کن.",
  "password-length":"رمز باید ۱۲ تا ۱۲۸ نویسه باشد.",
  "rate":"تعداد تلاش‌ها زیاد است. یک دقیقه دیگر دوباره امتحان کن."
};
account.onsubmit = async event => {
  event.preventDefault();
  if (demo) {
    location.href = role === "student" ? "student-preview.html" : "panel.html#"+role;
    return;
  }
  if (submit.disabled) return;
  const data = Object.fromEntries(new FormData(account));
  data.name = data.username;
  data.signup = {role,birthMonth,accepted:fields.accepted.checked};
  submit.disabled = account.querySelector(".back").disabled = true;
  try {
    const response = await fetch("/api/school/register",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)
    });
    const result = await response.json();
    if (response.ok && result.ok) location.replace("panel.html");
    else byId("message").textContent = errors[result.error] || "اطلاعات حساب را بررسی کن.";
  } catch {
    byId("message").textContent = "ارتباط با مدرسه برقرار نشد. دوباره امتحان کن.";
  } finally {
    submit.disabled = account.querySelector(".back").disabled = false;
  }
};
