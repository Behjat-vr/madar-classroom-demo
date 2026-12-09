"use strict";
(() => {
  const api = "/api/school/";
  const el = id => document.getElementById(id);
  const content = el("school-content");
  const tabs = el("school-tabs");
  let state, selected, running = false, agentStatus;
  const roles = {admin:"مدیر",teacher:"معلم",parent:"والدین",student:"دانش‌آموز"};
  const number = value => String(value).replace(/\d/g,d => "۰۱۲۳۴۵۶۷۸۹"[d]);
  const date = new Intl.DateTimeFormat("fa-IR-u-ca-persian",{timeZone:"Asia/Tehran",dateStyle:"medium",timeStyle:"short"});
  const errors = {"registration-unavailable":"ثبت‌نام هنوز در این نسخه فعال نیست. اگر حساب داری، از بخش ورود استفاده کن.","invalid-invite":"کد دعوت معتبر یا قابل استفاده نیست. کد را با مدرسه بررسی کن.","profile-changed":"پاسخ‌ها در پنجرهٔ دیگری تغییر کردند. نسخهٔ تازه را مرور کن.","username-format":"نام کاربری باید ۳ تا ۴۰ نویسه و با حروف انگلیسی یا عدد باشد.","username-taken":"این نام کاربری قبلاً ثبت شده است.","password-length":"رمز باید ۱۲ تا ۱۲۸ نویسه باشد.",
    "answer-format":"پاسخ را مثل «۳/۴»، «سه چهارم» یا «برابر» بنویس.","empty-class":"کلاس دانش‌آموز فعال ندارد.","not-submitted":"دانش‌آموز هنوز تحویل نداده است.","already-submitted":"این مورد قابل تمدید نیست.",
    login:"نام کاربری یا رمز درست نیست.",forbidden:"دسترسی به این بخش مجاز نیست.",session:"دوباره وارد حساب شوید.",rate:"کمی صبر کنید و دوباره وارد شوید.",due:"موعد باید در آینده و حداکثر تا یک سال بعد باشد."};
  function node(tag,text,className) {
    const n = document.createElement(tag);
    if (text !== null && text !== undefined) n.textContent = text;
    if (className) n.className = className;
    return n;
  }
  function notice(text,failed=false) {
    const item = el("school-notice");
    item.textContent = text;
    item.hidden = !text;
    item.classList.toggle("error",failed);
  }
  async function request(route,body) {
    const response = await fetch(api+route,body === undefined ? {cache:"no-store"} : {
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error),{status:response.status});
    return result;
  }
  function box(title,...children) {
    const section = node("section",null,"card school-box");
    section.append(node("h2",title),...children);
    return section;
  }
  function group(...children) {
    const row = node("div",null,"school-grid");
    row.append(...children);
    return row;
  }
  function action(text,fn,style="secondary") {
    const b = node("button",text,style);
    b.type = "button";
    b.addEventListener("click",fn);
    return b;
  }
  function form(defs,caption,submit) {
    const f = node("form",null,"school-form");
    for (const [name,text,type,options] of defs) {
      const wrapper = node("label",text);
      const field = node(Array.isArray(options) ? "select" : type === "textarea" ? "textarea" : "input");
      field.name = name;
      if (field.tagName === "SELECT") {
        field.append(new Option("انتخاب کنید",""));
        for (const [value,title] of options) field.append(new Option(title,value));
      } else if (field.tagName === "INPUT") {
        field.type = type;
        if (type === "password") {field.autocomplete = name === "old" || caption === "ورود" ? "current-password" : "new-password";field.minLength=name==="key"?8:12;field.maxLength=name==="key"?512:128;}
        if (type === "number") {field.min=1;field.max=7;}
        if (type === "text") field.maxLength=100;
      } else field.maxLength=400;
      field.required = name !== "note";
      wrapper.append(field);
      f.append(wrapper);
    }
    const b = node("button",caption,"primary");
    f.append(b);
    f.addEventListener("submit",event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(f));
      void perform(() => submit(values),b,["ورود","ذخیره و آزمایش","ارسال پاسخ"].includes(caption) ? "" : "ثبت شد.");
    });
    return f;
  }
  async function perform(fn,button,text="ثبت شد.") {
    if (running) return;
    running = true;
    if (button) button.disabled = true;
    notice("");
    try { await fn(); notice(text); }
    catch (error) {
      notice(errors[error.message] || "انجام نشد. ورودی‌ها یا اتصال سرور را بررسی کنید.",true);
      if (error.status === 401 && error.message === "session") {state=null;render();}
    } finally { running=false; if (button) button.disabled=false; }
  }
  async function refresh() { state = await request("dashboard");
    if(state.user.role==="student"){try{state.lessons=(await request("studio",{action:"list"})).lessons;}catch{state.lessons=[];}}
    render(); }
  const mutate = (route,data) => async values => { await request(route,data(values)); await refresh(); };
  const id = (values,k) => Number(values[k]);
  const field = (name,title,type="text") => [name,title,type];
  const select = (name,title,options) => [name,title,"select",options];
  const items = (data,empty,draw) => {
    if (!data.length) return node("p",empty,"school-empty");
    const list = node("ul",null,"school-list");
    for (const entry of data) { const li=node("li");li.append(...draw(entry));list.append(li); }
    return list;
  };
  function kpis(list) {
    const grid=node("div",null,"school-summary");
    for (const [title,value] of list) {const tile=node("div",null,"card school-box");tile.append(node("strong",number(value)),node("p",title));grid.append(tile);}
    return grid;
  }
  const staff = role => state.users.filter(u => u.role === role && u.active).map(u=>[u.id,u.name+" ("+u.username+")"]);
  const classrooms = () => state.classes.map(c=>[c.id,c.name]);
  function adminPeople() {
    const userForm=form([field("name","نام نمایشی"),field("username","نام کاربری انگلیسی"),
      select("role","نقش",[["teacher","معلم"],["parent","والد"],["student","دانش‌آموز"]]),field("password","رمز اولیه","password")],
      "ساخت حساب",mutate("create-user",v=>v));
    const users=items(state.users,"حسابی ثبت نشده.",u=>{
      const summary=node("details",null,"school-record");
      summary.append(node("summary",u.name+" ("+u.username+") · "+roles[u.role]+(u.active ? "" : " · غیرفعال")));
      if (u.role !== "admin") summary.append(action(u.active ? "غیرفعال کردن" : "فعال کردن",e=>void perform(mutate("set-active",()=>({id:u.id,active:!u.active})),e.currentTarget)),
        form([field("password","رمز تازه","password")],"بازنشانی رمز",mutate("reset-password",v=>({id:u.id,password:v.password}))));
      return [summary];
    });
    return group(box("حساب تازه",userForm),box("حساب‌های مدرسه",users));
  }
  function adminClasses() {
    const create=form([field("name","نام کلاس"),select("teacher","معلم کلاس",staff("teacher"))],"ساخت کلاس",mutate("create-class",v=>({name:v.name,teacher:id(v,"teacher")})));
    const enroll=form([select("classId","کلاس",classrooms()),select("student","دانش‌آموز",staff("student"))],"افزودن به کلاس",mutate("enroll",v=>({classId:id(v,"classId"),student:id(v,"student")})));
    const list=items(state.classes,"هنوز کلاسی ساخته نشده.",c=>[node("strong",c.name),node("p","معلم "+c.teacher),node("p",state.enrollment.filter(e=>e.class_id===c.id).map(e=>e.student).join("، ") || "بدون دانش‌آموز")]);
    return group(box("کلاس‌های مدرسه",list),box("ساخت کلاس و ثبت‌نام",create,node("h3","عضویت دانش‌آموز"),enroll));
  }
  function families() {
    const add=form([select("parent","حساب والد",staff("parent")),select("student","فرزند",staff("student"))],"ثبت ارتباط",mutate("link-parent",v=>({parent:id(v,"parent"),student:id(v,"student")})));
    const list=items(state.family,"ارتباطی ثبت نشده.",f=>[node("span",f.parent+" ← "+f.student),
      action("قطع دسترسی",e=>void perform(mutate("unlink-parent",()=>({parent:f.parent_id,student:f.student_id})),e.currentTarget))]);
    return group(box("ارتباط تازه",add),box("دسترسی‌های والدین",list));
  }
  function agent() {
    const view=box("درگاه استاد رضایی",node("p","کلید را همین‌جا وارد کنید. مدار اتصال را می‌سنجد و فقط پس از پاسخ موفق، کلید را روی همین دستگاه ذخیره می‌کند."));
    const result=node("p",agentStatus || "تست اتصال با یک پیام نمونه، بدون اطلاعات دانش‌آموز انجام می‌شود.");
    const check=async body=>{
      const data=await request("agent",body);
      agentStatus = !data.configured ? "کلید یا مدل پیکربندی نشده است." : data.reachable ? "اتصال برقرار است · "+data.model :
        "اتصال برقرار نشد · "+(data.error || "پاسخ خالی") + " · "+data.model;
      if (!data.reachable && data.error) agentStatus="اتصال برقرار نشد · "+data.error;
      result.textContent=agentStatus;
    };
    const input=form([field("key","کلید API","password")],"ذخیره و آزمایش",async values=>{input.reset();await check(values);});
    const test=action("آزمایش کلید ذخیره‌شده",e=>void perform(()=>check({}),e.currentTarget,""));
    view.append(result,input,test);
    return view;
  }
  function record(t,extra,showStudent=false) {
    const detail=node("details",null,"school-record");
    const header=node("summary",t.title+(showStudent ? " · "+t.student : ""));
    const status=t.submitted ? (t.correct ? "درست" : "برای مرور") : t.due<Date.now() ? "مهلت گذشته" : "در انتظار تحویل";
    header.append(node("span",status,"school-label"));
    detail.append(header,node("p",t.className+" · "+tutorEngine.skills[t.skill].name),node("p","مهلت تهران · "+date.format(t.due)));
    if (t.note) detail.append(node("p",t.note));
    if (t.submitted) detail.append(node("p","تحویل · "+date.format(t.submitted)+(t.submitted>t.due ? " · دیرهنگام" : "")));
    if (t.submitted && t.answer) detail.append(node("p","پاسخ دانش‌آموز · "+t.answer));
    if (t.feedback) detail.append(node("p","بازخورد معلم · "+t.feedback));
    if (extra) detail.append(extra);
    return detail;
  }
  function recordList(title,data,make) {
    return box(title,items(data,"هنوز موردی ثبت نشده.",t=>[make(t)]));
  }
  function teacherPublish() {
    const fields=[field("title","عنوان تکلیف"),select("classId","کلاس",classrooms()),select("skill","مهارت",tutorEngine.skills.map((s,i)=>[i,s.name])),
      field("due","تاریخ و ساعت به وقت تهران","datetime-local"),field("note","توضیح برای دانش‌آموز","textarea")];
    const publish=form(fields,"انتشار تکلیف",mutate("publish",v=>({...v,classId:id(v,"classId"),skill:id(v,"skill"),due:Date.parse(v.due+"+03:30")})));
    const roster=items(state.roster,"مدیر هنوز دانش‌آموزی اضافه نکرده است.",r=>[node("span",r.student+" · "+r.className)]);
    return group(box("تکلیف تازه",publish),box("فهرست دانش‌آموزان",roster));
  }
  function teacherRecord(t) {
    const extra=t.submitted ? form([field("text","بازخورد برای دانش‌آموز و والد","textarea")],"ثبت بازخورد",
      mutate("feedback",v=>({task:t.id,student:t.studentId,text:v.text}))) :
      form([field("days","افزودن ۱ تا ۷ روز به مهلت","number")],"تمدید فردی",mutate("extend",v=>({task:t.id,student:t.studentId,days:id(v,"days")})));
    return record(t,extra,true);
  }
  function studentTask(t) {
    const section=node("div",null,"school-stack");
    const load=action(t.submitted ? "دیدن پاسخ تشریحی" : "باز کردن سؤال",e=>void perform(async()=>{
      const data=await request("question?id="+t.id);
      const question=node("div",null,"school-question");question.append(node("h3",data.prompt));
      if (data.bar) {
        const bar=node("div",null,"teaching-bar");bar.setAttribute("role","img");bar.setAttribute("aria-label",number(data.bar.lit)+" قسمت رنگی از "+number(data.bar.count)+" قسمت مساوی");
        for (let i=0;i<data.bar.count;i++)bar.append(node("span",i<data.bar.lit ? "✦" : "–",i<data.bar.lit ? "lit" : ""));
        question.append(bar);
      }
      if (data.expression) {
        const expression=node("p",data.expression.join("   "),"tutor-expression");expression.dir="ltr";question.append(expression);
      }
      if (data.explanation) question.append(node("p",data.explanation));
      else question.append(form([field("answer","جواب تو")],"تحویل پاسخ",mutate("submit",v=>({task:t.id,answer:v.answer}))));
      section.replaceChildren(question);
    },e.currentTarget,""));
    section.append(load);
    return record(t,section);
  }
  const views={
    admin:[["people","حساب‌ها",adminPeople],["classes","کلاس‌ها",adminClasses],["family","خانواده‌ها",families],["agent","اتصال استاد رضایی",agent]],
    teacher:[["publish","تکلیف و کلاس",teacherPublish],["results","تحویل‌ها",()=>recordList("وضعیت تکلیف‌ها",state.tasks,teacherRecord)]],
    parent:[["progress","گزارش فرزند",()=>{
      const grid=node("div",null,"school-stack");
      if (!state.children.length) grid.append(box("هنوز فرزندی متصل نیست",node("p","مدیر مدرسه می‌تواند حساب فرزند را به حساب شما وصل کند.")));
      for (const c of state.children) {
        const tasks=state.tasks.filter(t=>t.studentId===c.id);
        grid.append(recordList(c.name+" · "+number(tasks.filter(t=>t.submitted).length)+" تحویل",tasks,t=>record(t)));
      }
      return grid;
    }]],
    student:[["work","تکلیف‌های کلاسی",()=>recordList("تکلیف‌های معلم",state.tasks,studentTask)]]
  };
  function security() {
    return box("تغییر رمز",form([field("old","رمز فعلی","password"),field("password","رمز تازه","password")],"تغییر رمز",mutate("password",v=>v)));
  }
  let draft=null;
  function greeting() {
    const profile=state.intake;
    const card=box("گفت‌وگو با استاد رضایی");
    const home=()=>{selected=views[state.user.role][0][0];render();};
    if (!draft && !profile.answers.length) draft={answers:[],step:0,reply:"",revision:profile.revision};
    if (!draft || draft.step===profile.fields.length) {
      card.append(node("p",draft ? "این پاسخ‌ها را مرور کن. با تأیید تو در حساب مدرسه ذخیره می‌شوند." : "این پاسخ‌ها در حساب تو ثبت شده‌اند."));
      const values=draft?.answers || profile.answers;
      profile.fields.forEach((question,i)=>{
        card.append(node("h3",question),node("p",values[i]));
      });
      card.append(action("ویرایش پاسخ‌ها",()=>{draft={answers:values.slice(),step:0,reply:"",revision:profile.revision};render();}));
      if (draft) card.append(action("تأیید و ذخیره",event=>void perform(async()=>{
        try {await request("intake-save",{answers:draft.answers,revision:draft.revision});}
        catch(error){if(error.status===409){draft=null;await refresh();throw new Error("profile-changed");}throw error;}
        draft=null;selected="intake";await refresh();
      },event.currentTarget,"اطلاعات در حساب تو ذخیره شد."),"primary"));
      else card.append(action("رفتن به پنل",home));
      return card;
    }
    const turn=draft.step;
    card.append(node("p",profile.online ? "پاسخ این گفت‌وگو برای استاد رضایی به سرویس مدل فرستاده می‌شود. فقط دربارهٔ آموزش بنویس." : "استاد رضایی در حالت محلی است. برای شروع، دو سؤال دربارهٔ یادگیری دارم."));
    if(draft.reply)card.append(node("p",draft.reply,"intake-reply"));
    card.append(node("h3","سؤال "+number(turn+1)+" از "+number(profile.fields.length)));
    const conversation=form([field("text",profile.fields[turn],"textarea")],"ارسال پاسخ",async v=>{
      const current=draft;
      const reply=await request("intake-turn",{step:turn,text:v.text});
      if(current!==draft)return;
      draft.reply=(reply.offline?"مدل در دسترس نبود. ":"")+reply.text;
      if(reply.accept){draft.answers[turn]=v.text.trim();draft.step++;}
      else draft.answers[turn]=v.text;
      render();
    });
    const input=conversation.elements.text;
    input.maxLength=200;input.value=draft.answers[turn] || "";
    card.append(conversation,action("بعداً تکمیل می‌کنم",home));
    return card;
  }
  let authMode = "login";
  function authScreen() {
    const registering = authMode === "register";
    const card = box(registering ? "حساب تازه" : "حساب مدرسه");
    card.classList.add("school-login", "school-auth");
    const modes = node("div",null,"school-auth-modes");
    for (const [mode,text] of [["login","ورود"],["register","ثبت‌نام"]]) {
      const tab = action(text,() => {
        authMode = mode;
        notice("");
        render();
        content.querySelector('[aria-pressed="true"]')?.focus();
      });
      tab.setAttribute("aria-pressed",String(authMode === mode));
      modes.append(tab);
    }
    const credentials = [field("username","نام کاربری"),field("password","رمز عبور","password")];
    const fields = registering ? [field("inviteCode","کد دعوت مدرسه"),field("name","نام نمایشی"),...credentials] : credentials;
    const auth = form(fields,registering ? "ساخت حساب" : "ورود",async values => {
      if (registering) {
        try {
          await request("register",{
            inviteCode:values.inviteCode.trim(),name:values.name.trim(),
            username:values.username.trim(),password:values.password
          });
        } catch (error) {
          if ([404,405,501].includes(error.status) || error instanceof SyntaxError || (error.status === 401 && error.message === "session")) throw Error("registration-unavailable");
          throw error;
        }
      } else await request("login",values);
      authMode = "login";
      await refresh();
    });
    auth.elements.username.autocomplete = "username";
    auth.elements.username.autocapitalize = "none";
    auth.elements.username.spellcheck = false;
    auth.elements.username.maxLength = 40;
    if (!registering) auth.elements.password.removeAttribute("minlength");
    if (registering) {
      auth.elements.inviteCode.autocomplete = "off";
      auth.elements.inviteCode.spellcheck = false;
      auth.elements.name.autocomplete = "nickname";
    }
    const reveal = action("نمایش رمز",() => {
      const visible = auth.elements.password.type === "password";
      auth.elements.password.type = visible ? "text" : "password";
      reveal.textContent = visible ? "پنهان کردن رمز" : "نمایش رمز";
    },"hint");
    auth.insertBefore(reveal,auth.querySelector('button'));
    card.append(modes,node("p",registering ?
      "کد دعوتی را وارد کن که از مدرسه گرفته‌ای. دسترسی حساب از روی همان دعوت تعیین می‌شود." :
      "با نام کاربری و رمز حساب مدرسه وارد شو."),auth);
    return card;
  }
  function invitations() {
    const admin=state.user.role==="admin";
    const students=admin ? state.users.filter(u=>u.role==="student" && u.active).map(u=>[u.id,u.name]) :
      [...new Map(state.roster.map(u=>[u.studentId,u.student])).entries()];
    const draft=form([
      select("role","نقش حساب",[[ "student","دانش‌آموز"],["parent","والد"],...(admin?[["teacher","معلم"]]:[])]),
      select("classId","کلاس مقصد",classrooms()),
      select("studentId","فرزند",students),
      select("expiresInHours","اعتبار دعوت",[[24,"یک روز"],[168,"هفت روز"],[720,"سی روز"]])
    ],"صدور کد دعوت",async values=>{
      const created=await request("create-invite",{
        role:values.role,expiresInHours:Number(values.expiresInHours),
        ...(values.role==="student"&&values.classId?{classId:Number(values.classId)}:{}),
        ...(values.role==="parent"&&values.studentId?{studentId:Number(values.studentId)}:{})
      });
      const code=node("input");code.type="text";code.readOnly=true;code.dir="ltr";code.value=created.inviteCode;
      const label=node("label","کد دعوت تازه");label.append(code);
      const copied=node("p");copied.setAttribute("role","status");
      const copy=action("کپی کد دعوت",async()=>{
        try{await navigator.clipboard.writeText(code.value);copied.textContent="کد کپی شد.";}
        catch{code.focus();code.select();copied.textContent="کد انتخاب شد. آن را از منوی دستگاه کپی کن.";}
      });
      issued.replaceChildren(node("p","کد را اکنون بردار. در فهرست دعوت‌ها دوباره نمایش داده نمی‌شود."),label,copy,copied);
      await loadList();
    });
    draft.elements.role.value="student";
    draft.elements.expiresInHours.value="168";
    for(const key of ["classId","studentId"])if(admin)draft.elements[key].options[0].textContent="اتصال در فرصتی دیگر";
    function updateScope(){
      for(const [key,role] of [["classId","student"],["studentId","parent"]]){
        const input=draft.elements[key],show=draft.elements.role.value===role;
        input.parentElement.hidden=!show;input.disabled=!show;input.required=show&&!admin;
      }
    }
    draft.elements.role.onchange=updateScope;updateScope();
    const issued=node("div"),list=node("div"),refreshList=action("به‌روزرسانی دعوت‌ها",e=>void perform(loadList,e.currentTarget,""));
    list.setAttribute("aria-live","polite");
    const card=box("مدیریت دعوت‌ها",draft,issued,node("h3","دعوت‌های صادرشده"),refreshList,list);
    async function loadList(){
      const {invites}=await request("invites");
      list.replaceChildren();
      const statuses={active:"فعال",used:"استفاده‌شده",expired:"منقضی یا باطل‌شده"};
      list.append(items(invites,"هنوز دعوتی صادر نشده است.",invite=>{
        const result=[node("strong","دعوت "+number(invite.id)+" · "+roles[invite.role]+" · "+statuses[invite.status]),
          node("p",[invite.className,invite.studentName,"اعتبار تا "+date.format(invite.expiresAt)].filter(Boolean).join(" · "))];
        if(invite.status==="active")result.push(action("ابطال دعوت",e=>{
          if(!confirm("این دعوت باطل شود؟"))return;
          void perform(async()=>{await request("revoke-invite",{id:invite.id});await loadList();},e.currentTarget,"دعوت باطل شد.");
        }));
        return result;
      }));
    }
    list.textContent="در حال دریافت دعوت‌ها…";
    loadList().catch(error=>{list.textContent=errors[error.message]||"دریافت دعوت‌ها انجام نشد. دوباره تلاش کن.";});
    return card;
  }
  function render() {
    const logged=Boolean(state?.user);
    document.body.classList.toggle("student-space",state?.user?.role==="student");
    if(state?.user?.role==="student")studentGlitter();
    tabs.hidden=!logged;
    el("school-logout").hidden=!logged;
    if (!logged) {
      draft=null;
      el("school-title").textContent=authMode==="register"?"ثبت‌نام در مدرسه":"ورود به مدرسه";
      el("school-subtitle").textContent="مدرسهٔ هوشمند استاد رضایی";
      content.replaceChildren(authScreen());
      return;
    }
    const user=state.user;
    el("school-title").textContent="پنل "+roles[user.role];
    el("school-subtitle").textContent=user.name;
    const options=[...views[user.role],["intake","گفت‌وگو با استاد رضایی",greeting],["security","رمز و حساب",security]];
    if (["admin","teacher"].includes(user.role)) options.push(["invites","دعوت‌ها",invitations]);
    if (["teacher","student","parent"].includes(user.role)) options.push(["studio","درس‌های کلاس",()=>{
      const link=node("a",user.role==="teacher"?"ساخت، بازبینی و انتشار درس":user.role==="parent"?"نتیجهٔ تمرین و تکلیف فرزندم":"یادگیری و تکلیف با استاد رضایی");link.href="lesson-studio.html";
      return box("درس‌های کلاس",link);
    }]);
    if(user.role!=="admin") options.push(["reference","کارگاه کسرها",()=>{
      const link=node("a","ورود به کارگاه جمع کسرها ←");link.href="reference.html";
      const section=box("شواهد کارگاه",link);
      for(const report of state.reference || []){
        section.append(node("h3",report.name+" · "+report.phase));
        if(report.trace.some(e=>e.tool==="refer"))section.append(node("strong","درخواست مرور با آموزگار ثبت شده است."));
        for(const e of report.trace.filter(t=>t.tool==="answer"))
          section.append(node("p",[e.problem,e.answer,e.outcome].join(" · ")));
      }
      if(!state.reference?.length)section.append(node("p","هنوز فعالیتی با حساب مدرسه ثبت نشده است."));
      return section;
    }]);
    if(user.role==="student"){
      options.unshift(["home","کلاس من",()=>studentHome({name:user.name,tasks:state.tasks,lessons:state.lessons||[],onWork:()=>{selected="work";render();},onAccount:()=>{selected="security";render();},onIntake:()=>{selected="intake";render();},onLogout:()=>el("school-logout").click()})]);
    }else if(!selected && !state.intake.answers.length)selected="intake";
    const active=options.find(v=>v[0]===selected) || options[0];
    tabs.replaceChildren(...options.map(v=>{
      const b=action(v[1],()=>{selected=v[0];notice("");render();tabs.querySelector("[aria-current]")?.focus();});
      if(v===active)b.setAttribute("aria-current","page");
      return b;
    }));
    const total=state.tasks?.length;
    const stats=user.role==="admin" ? [["حساب",state.users.length],["کلاس",state.classes.length],["تحویل",state.deliveries.submitted]] :
      [["تکلیف",total],["تحویل‌شده",state.tasks.filter(t=>t.submitted).length]];
    content.replaceChildren(...(active[0]==="home"?[]:[kpis(stats)]),active[2]());
  }
  el("school-logout").addEventListener("click",e=>void perform(async()=>{
    await request("logout",{});state=null;selected=null;agentStatus=null;render();
  },e.currentTarget,""));
  refresh().catch(error=>{state=null;render();if(error.status!==401)notice("پنل مدرسه به سرور محلی مدار نیاز دارد.",true);});
})();
