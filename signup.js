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
function navigate(step) {
  history.pushState({step,role,birthMonth},"","#"+step);
  show(step);
}
function show(step) {
  if (step !== "account") setVisible(false);
  if (step === "roles") role = undefined;
  if (step === "roles" || step === "signin") {
    account.reset();
    birthday.reset();
    birthday.elements.month.setCustomValidity("");
  }
  if (step === "account") credentials();
  for (const name of ["roles","played","birthday","account","school","signin"]) byId(name).hidden = step !== name;
  document.body.dataset.step = step;
  const entry = document.querySelector(".enter");
  entry.href = step === "signin" ? "#roles" : "#login";
  entry.textContent = step === "signin" ? "ثبت‌نام" : "ورود";
  document.querySelector("nav span").textContent = step === "signin" ? "حساب نداری؟" : "قبلاً حساب ساخته‌ای؟";
  byId("login").hidden = !["account","birthday"].includes(step);
  if (step !== "signin") {
    byId("signin").reset();
    if (!demo) {
      byId("signin").elements.password.type = "password";
      byId("showLogin").textContent = "نمایش";
    }
  }
  const title = byId(step).querySelector("h1,h2");
  title.tabIndex = -1;
  title.focus({preventScroll:true});
  window.scrollTo(0,0);
}
function credentials() {
  account.querySelector("h2").textContent = role === "student" ? "من بازیکن تازه‌ام" : "ثبت‌نام " + roles[role];
  const guardian = role === "student" && today - birthMonth < 156;
  byId("guardian").hidden = fields.guardianEmail.disabled = !guardian;
  fields.guardianEmail.required = guardian;
  if (!guardian) fields.guardianEmail.value = "";
  byId("message").textContent = "";

}
for (const button of document.querySelectorAll("[data-role]")) {
  button.onclick = () => {
    role = button.dataset.role;
    birthMonth = undefined;
    if (role === "school") navigate("school");
    else if (role === "student") navigate("played");
    else navigate("account");
  };
}
for (const button of document.querySelectorAll("button.back")) {
  button.onclick = () => {
    if (button.form === account && role === "student") history.back();
    else navigate("roles");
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
  history.replaceState({step:"birthday",role,birthMonth},"","#birthday");
  navigate("account");
};
for (const link of document.querySelectorAll("[data-info]")) {
  link.onclick = () => byId(link.dataset.info).showModal();
}
function setVisible(visible) {
  fields.password.type = visible ? "text" : "password";
  byId("reveal").textContent = visible ? "پنهان" : "نمایش";
  byId("reveal").setAttribute("aria-pressed",String(visible));
  byId("reveal").setAttribute("aria-label",visible ? "پنهان کردن رمز" : "نمایش رمز");
}
byId("reveal").onclick = () => setVisible(fields.password.type==="password");
const submit = account.querySelector(".primary");
if (demo) {
  byId("credentials").remove();
  byId("signin").querySelector("h2").textContent = "ورود به نسخهٔ نمایشی";
  byId("signin").querySelector(".primary").textContent = "مشاهدهٔ پنل نمونه";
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
  data.name = data.firstName.trim() + " " + data.initial;
  delete data.firstName;
  delete data.initial;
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

byId("new").onclick = () => navigate("birthday");
const signin = byId("signin");
function route() {
  byId("loginError").textContent = "";
  const saved = history.state;
  if (saved?.step && location.hash === "#"+saved.step) {
    role = saved.role;
    birthMonth = saved.birthMonth;
    if (saved.step === "birthday" && Number.isInteger(birthMonth)) {
      birthday.elements.month.value = birthMonth % 12 + 1;
      birthday.elements.year.value = Math.floor(birthMonth / 12);
    }
    show(saved.step);
  } else {
    show(location.hash === "#login" ? "signin" : "roles");
  }
}
window.addEventListener("popstate",route);
if (!demo) {
  byId("showLogin").onclick = () => {
    const password = signin.elements.password;
    password.type = password.type === "password" ? "text" : "password";
    byId("showLogin").textContent = password.type === "password" ? "نمایش" : "پنهان";
  };
}
signin.onsubmit = async event => {
  event.preventDefault();
  if (demo) {
    location.href = role === "student" ? "student-preview.html" : "panel.html";
    return;
  }
  const action = signin.querySelector(".primary");
  if (action.disabled) return;
  action.disabled = true;
  try {
    const response = await fetch("/api/school/login",{
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify(Object.fromEntries(new FormData(signin)))
    });
    if (response.ok) location.replace("panel.html");
    else byId("loginError").textContent = response.status === 429 ? errors.rate : "نام کاربری یا رمز عبور درست نیست.";
  } catch {
    byId("loginError").textContent = "ارتباط با مدرسه برقرار نشد. دوباره امتحان کن.";
  } finally {
    action.disabled = false;
  }
};
route();
