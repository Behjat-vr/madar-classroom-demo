"use strict";
(() => {
  const root=document.querySelector("#studio"), notice=document.querySelector("#notice");
  const remote=location.hostname==="behjat-vr.github.io";
  const url=remote?"https://slvr-zheli-lab.mh-rezaiy-vr.workers.dev/api/studio":"/api/school/studio";
  const keyName="slvr.lesson-studio.teacher.v1";
  const invite=new URLSearchParams(location.hash.slice(1)).get("class");
  let secret="",state,tab="lesson",selected=null,dirty=false,busy=false;
  try {if (!invite) secret=sessionStorage.getItem(keyName)||"";} catch {}
  const errors={session:"برای ادامه وارد حساب مدرسه شو یا کلید ورود معلم را بررسی کن.",forbidden:"اجازهٔ این عملیات را نداری.",changed:"این نسخه تغییر کرده است. آخرین نسخه را بارگیری کن و دوباره مرور کن.",invalid:"مقدارها، طول نوشته‌ها و انتخاب سؤال‌ها را بررسی کن.","questions-needed":"دست‌کم یک سؤال از بانک انتخاب و درس را ذخیره کن.","generation-failed":"ژلی فعلاً پیش‌نویس نداد. نوشته‌هایت حفظ شده‌اند.","rate":"لطفاً کمی بعد دوباره تلاش کن."};
  function el(tag,text){const n=document.createElement(tag);if(text)n.textContent=text;return n;}
  function button(text,run,primary=false){
    const b=el("button",text);b.type="button";if(primary)b.className="primary";
    b.onclick=()=>void act(run);return b;
  }
  async function act(run){
    if(busy)return;
    busy=true;root.inert=true;notice.textContent="";
    try{await run();}catch(e){notice.textContent=errors[e.message] || "عملیات کامل نشد. اتصال را بررسی کن و دوباره تلاش کن.";}
    finally{root.inert=false;busy=false;}
  }
  async function api(data){
    const headers={"Content-Type":"application/json"};
    if(remote && secret && !invite)headers.Authorization="Bearer "+secret;
    const r=await fetch(url,{method:"POST",headers,credentials:remote?"omit":"same-origin",redirect:"error",cache:"no-store",
      body:JSON.stringify({...data,...(invite?{invite}:{})})});
    const v=await r.json();if(!r.ok)throw Error(v.error);return v;
  }
  function field(parent,title,value="",multiline=false,max=120){
    const label=el("label",title),n=el(multiline?"textarea":"input");
    n.value=value;n.maxLength=max;label.append(n);parent.append(label);return n;
  }
  function section(title){const s=el("section");s.append(el("h2",title));return s;}
  function allowChange(){return !dirty || confirm("تغییرهای ذخیره‌نشده کنار گذاشته شوند؟");}
  async function load(){state=await api({action:"list"});dirty=false;render();}
  function start(){
    root.replaceChildren();
    const s=section("ورود به کارگاه");root.append(s);
    if(!remote){const a=el("a","ورود از پنل مدرسه");a.href="panel.html";s.append(a);return;}
    if(invite){s.append(el("p","دعوت کلاس در دسترس نیست یا اتصال برقرار نشد."),button("تلاش دوباره",load));return;}
    const name=field(s,"نام کلاس جدید","",false,90);
    s.append(button("ساخت فضای خصوصی معلم",async()=>{
      const v=await api({action:"create-workspace",name:name.value});remember(v.secret);await load();
      notice.textContent="کلاس آماده شد. کلید ورود را از «دسترسی کلاس» برای بازگشت نگه دار.";
    },true));
    const input=field(s,"کلید ورود به فضای قبلی");input.type="password";
    s.append(button("ورود معلم",async()=>{remember(input.value.trim());await load();}));
  }
  function remember(v){secret=v;try{if(v)sessionStorage.setItem(keyName,v);else sessionStorage.removeItem(keyName);}catch{}}
  function access(){
    const s=section("دسترسی کلاس");
    const info=el("details");info.append(el("summary","نمایش کلید خصوصی ورود معلم"),el("p","این کلید اختیار ویرایش و انتشار دارد. برای دانش‌آموز فقط پیوند کلاس را بفرست."),el("code",secret));s.append(info);
    for(const c of state.classes){
      const a=el("a","پیوند دانش‌آموزان «"+c.name+"»");const u=new URL(location.href);u.hash="class="+c.id;a.href=u.href;s.append(el("p"));
      s.lastChild.append(a);
    }
    const name=field(s,"نام کلاس دیگر","",false,90);
    s.append(button("افزودن کلاس",async()=>{await api({action:"add-class",name:name.value});await load();}),button("خروج از فضای معلم",()=>{remember("");state=null;start();}));
    return s;
  }
  function contents(parent,data,teacher){
    parent.append(el("h3",data.title),el("p",data.goal),el("p",data.body));
    const list=el("ol");
    for(const q of data.questions){const li=el("li",teacher?q.prompt:q);if(teacher)li.append(el("p","پاسخ مرجع · "+q.answer));list.append(li);}
    parent.append(list);
  }
  function students(){
    root.replaceChildren(el("h2","درس‌های منتشرشده"));
    if(!state.lessons.length)root.append(el("p","هنوز درسی برای این کلاس منتشر نشده است."));
    for(const l of state.lessons){const a=el("article");a.append(el("small",state.classes.find(c=>String(c.id)===l.classId)?.name));contents(a,l,false);root.append(a);}
  }
  function render(){
    if(state.role==="student"){students();return;}
    root.replaceChildren();
    const nav=el("nav");
    for(const [k,title] of [["lesson","درس‌ها"],["question","بانک سؤال"],...(remote?[["access","دسترسی کلاس"]]:[])]){
      const b=button(title,()=>{if(allowChange()){tab=k;selected=null;dirty=false;render();}});b.setAttribute("aria-pressed",String(tab===k));nav.append(b);
    }
    root.append(nav);
    if(tab==="access"){root.append(access());return;}
    const isLesson=tab==="lesson",library=section(isLesson?"درس‌های من":"سؤال‌های من"),row=el("div");row.className="actions";
    row.append(button(isLesson?"درس جدید":"سؤال جدید",()=>{if(allowChange()){selected=null;dirty=false;render();}}));
    for(const item of state.items.filter(i=>i.kind===tab)){
      const b=button(item.title||item.prompt,()=>{if(allowChange()){selected=item.id;dirty=false;render();}});b.setAttribute("aria-pressed",String(item.id===selected));row.append(b);
    }
    library.append(row);root.append(library);
    const item=state.items.find(i=>i.id===selected),s=section(item?"ویرایش پیش‌نویس":isLesson?"ساخت درس":"افزودن سؤال");
    const names=isLesson?[["title","عنوان درس",120],["goal","هدف یادگیری",350],["body","متن درس و مثال",3000]]:[["prompt","صورت سؤال",550],["answer","پاسخ مرجع معلم",550]];
    const fields={},refs=[];
    for(const [k,label,max] of names)fields[k]=field(s,label,item?.[k]||"",k!=="title",max);
    if(isLesson){
      const bank=el("fieldset");bank.append(el("legend","انتخاب سؤال از بانک"));
      const questions=state.items.filter(i=>i.kind==="question");
      if(!questions.length)bank.append(el("p","درس را ذخیره کن. سپس در بانک سؤال، اولین سؤال را بساز."));
      for(const q of questions){const l=el("label"),c=el("input");c.type="checkbox";c.value=q.id;c.checked=!!item?.questions.includes(q.id);l.append(c,document.createTextNode(q.prompt));refs.push(c);bank.append(l);}
      s.append(bank);
    }
    const data=()=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value]));
    const helper=el("details");helper.append(el("summary","نوشتن یا ویرایش با ژلی"));
    const instruction=field(helper,"موضوع، پایه یا تغییر موردنظر","",false,600);
    helper.append(button("پیشنهاد ژلی",async()=>{
      const v=await api({action:"assist",kind:tab,instruction:instruction.value,current:data()});
      for(const [k,n] of Object.entries(fields))n.value=v.proposal[k];dirty=true;preview.replaceChildren();
      notice.textContent="پیشنهاد ژلی در فرم قرار گرفت. آن را مرور و ذخیره کن.";
    }));s.append(helper);
    const docId=item?.id || crypto.randomUUID();
    s.append(button("ذخیرهٔ پیش‌نویس",async()=>{
      const content=data();if(isLesson)content.questions=refs.filter(n=>n.checked).map(n=>n.value);
      await api({action:"save",kind:tab,id:docId,rev:item?.rev||0,content});
      selected=docId;await load();notice.textContent="پیش‌نویس ذخیره شد.";
    },true),button("بارگیری آخرین نسخه",async()=>{if(allowChange())await load();}));
    const preview=el("div");
    s.addEventListener("input",e=>{if(e.target!==instruction){dirty=true;preview.replaceChildren();}});
    root.append(s);
    if(!isLesson || !item)return;
    const publish=section("انتشار برای کلاس"),choice=el("select"),label=el("label","کلاس مقصد");
    for(const c of state.classes){const o=el("option",c.name);o.value=c.id;choice.append(o);}
    choice.onchange=()=>preview.replaceChildren();label.append(choice);publish.append(label);
    if(!state.classes.length)publish.append(el("p","برای انتشار ابتدا کلاس معلم را در پنل مدرسه تعریف کنید."));
    else publish.append(button("پیش‌نمایش نسخهٔ کلاس",async()=>{
      if(dirty){notice.textContent="ابتدا تغییرهای فرم را ذخیره کن.";return;}
      const classId=choice.value,v=await api({action:"preview",id:item.id,classId});
      preview.replaceChildren(el("h3","بازبینی برای «"+choice.selectedOptions[0].textContent+"»"));contents(preview,v.snapshot,true);
      preview.append(button("تأیید معلم و انتشار برای همین کلاس",async()=>{
        await api({action:"publish",approved:true,id:item.id,classId,signature:v.signature});
        await load();notice.textContent="نسخهٔ تأییدشده برای کلاس منتشر شد.";
      },true));
    }));
    for(const r of state.published.filter(r=>r.lesson===item.id))publish.append(el("p","آخرین انتشار · "+(state.classes.find(c=>String(c.id)===r.class_id)?.name||"")+" · "+new Date(r.time).toLocaleString("fa-IR")));
    publish.append(preview);root.append(publish);
  }
  addEventListener("hashchange",()=>location.reload());
  addEventListener("beforeunload",e=>{if(dirty){e.preventDefault();e.returnValue="";}});
  if(remote && !secret && !invite) start();
  else load().catch(e=>{start();notice.textContent=errors[e.message]||"بارگیری کارگاه انجام نشد.";});
})();
