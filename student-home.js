"use strict";
function studentHome({name,tasks,lessons,onWork,onAccount,onIntake,onLogout,studio="lesson-studio.html",demo=false}){
  function el(tag,text,cls){const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;}
  function link(text,href,cls="glass-action"){const a=el("a",text,cls);a.href=href;return a;}
  function button(text,fn,cls="glass-action"){const b=el("button",text,cls);b.type="button";b.onclick=fn;return b;}
  function image(src,alt){const i=el("img");i.src="assets/"+src;i.alt=alt;return i;}
  const num=n=>n.toLocaleString("fa-IR"),pending=tasks.filter(t=>!t.submitted).sort((a,b)=>a.due-b.due);
  const done=tasks.length-pending.length,lesson=lessons[0],task=pending[0];
  const root=el("section",null,"student-layout"),header=el("header",null,"student-head"),brand=el("div",null,"student-brand");
  const emblem=el("span",null,"school-emblem");
  emblem.innerHTML='<svg aria-hidden="true" viewBox="0 0 48 40" width="48" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"><path d="M2 13 24 2l22 11-22 11zM11 19v11l13 7 13-7V19m8-4v13"/></svg>';
  brand.append(emblem,el("b","مدرسه هوشمند"),el("small","آموزش خصوصی با هوش مصنوعی"));
  const worldTitle = "دنیای ریاضی استاد رضایی";
  const worldUrl = "world.html?from=student";
  const search=el("div",null,"student-search"),input=el("input"),hits=el("div",null,"student-hits");
  input.type="search";input.placeholder="جستجو در درس‌ها و تکالیف…";input.setAttribute("aria-label","جستجو در درس‌ها و تکالیف");
  const shortcut=el("kbd","Ctrl + K");search.append(el("span","⌕"),input,shortcut,hits);hits.hidden=true;
  input.oninput=()=>{const q=input.value.trim();hits.replaceChildren();hits.hidden=!q;if(!q)return;
    if(worldTitle.includes(q)) hits.append(link(worldTitle,worldUrl));
    for(const l of lessons.filter(l=>l.title.includes(q)))hits.append(link(l.title,studio));
    for(const t of tasks.filter(t=>t.title.includes(q)))hits.append(button(t.title,openWork));
    if(!hits.childElementCount)hits.append(el("p","نتیجه‌ای پیدا نشد."));
  };
  input.onkeydown=e=>{if(e.key==="Escape"){input.value="";input.oninput();}};
  const profile=el("details",null,"student-account"),summary=el("summary");summary.append(image("rezai-avatar.svg",""),el("b",name),el("small",demo?"پایه هشتم · نمونه":"حساب دانش‌آموز"));profile.append(summary);
  for(const [label,fn] of [["رمز و حساب",onAccount],["معرفی به معلم",onIntake],["خروج",onLogout]])if(fn)profile.append(button(label,fn));
  if(demo)profile.append(el("small","پیش‌نمایش با داده‌های نمونه"));
  const identity=el("div",null,"student-identity"),bell=button("",()=>open(1),"student-bell");
  bell.setAttribute("aria-label","اعلان تکلیف‌ها: "+num(pending.length)+" در انتظار تحویل");
  bell.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" width="24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zM10 20q2 2 4 0"/></svg>';
  if(pending.length)bell.append(el("small",num(pending.length)));
  identity.append(bell,profile);header.append(brand,search,identity);
  const nav=el("nav",null,"student-shortcuts");nav.setAttribute("aria-label","بخش‌های کلاس من");
  const labels=["برنامه درسی","تکالیف","پیشرفت","گفت‌وگو با معلم"],symbols=["▦","☑","▥","☏"];
  const sections=labels.map((label,i)=>{const d=el("details",null,"student-fold"),s=el("summary",symbols[i]+"　"+label);d.append(s);return d;});
  function open(i){sections[i].open=true;sections[i].scrollIntoView({block:"center"});sections[i].querySelector("summary").focus({preventScroll:true});}
  function openWork(){if(onWork)onWork();else open(1);}
  nav.append(button("⌂　کلاس من",()=>header.scrollIntoView(),"glass-action bright"));
  labels.forEach((label,i)=>nav.append(button(symbols[i]+"　"+label,()=>open(i))));
  const home=el("div",null,"crystal-home"),hero=el("div",null,"crystal-hero"),info=el("div",null,"crystal-info");
  info.append(el("p",name+" جان، به کلاس هوشمند خوش آمدی 👋"),el("span","درس جاری","crystal-tag"),el("h2",lesson?.title||"کلاس هوشمند من"),el("p",lesson?.goal||"درس‌های تأییدشدهٔ معلم را اینجا دنبال کن."));
  const meter=el("div",null,"student-meter"),bar=el("progress");bar.max=100;bar.value=tasks.length?Math.round(100*done/tasks.length):0;bar.setAttribute("aria-label","درصد تکلیف‌های تحویل‌شده");meter.append(bar,el("small",num(bar.value)+"٪ تحویل تکالیف"));
  const actions=el("div",null,"crystal-actions");actions.append(link("▷　ادامهٔ یادگیری",studio,"glass-action bright"),button("▤　مرور سریع",()=>open(0)));info.append(meter,actions);
  const art=el("div",null,"crystal-art");art.append(image("student-guide.webp","استاد رضایی کنار لپ‌تاپ"),el("aside","با هم قدم‌به‌قدم یاد می‌گیریم! ✨"));
  hero.append(info,art);
  const grid=el("div",null,"crystal-grid"),plan=el("section",null,"crystal-card"),analysis=el("section",null,"crystal-card");
  plan.append(el("h3","▦　برنامه امروز"),link(lesson?"ادامهٔ درس "+lesson.title:"ورود به درس‌های کلاس",studio),button(task?"تحویل تکلیف "+task.title:"مشاهدهٔ تکلیف‌ها",openWork));
  plan.append(link("✨　"+worldTitle,worldUrl));
  analysis.append(el("h3","✧　نگاهی به یادگیری من"),el("p","✓　تحویل شده: "+num(done)+" تکلیف"),el("p","▥　در انتظار تحویل: "+num(pending.length)+" تکلیف"),el("p","♧　گام بعدی: "+(task?.title||lesson?.title||"شروع اولین درس")));
  grid.append(plan,analysis);home.append(hero,grid);
  for(const l of lessons)sections[0].append(link(l.title,studio));
  if(!lessons.length)sections[0].append(el("p","هنوز درسی منتشر نشده است."));
  for(const t of tasks)sections[1].append(el("p",t.title+" · "+(t.submitted?"تحویل شده":"در انتظار تحویل")));
  if(!tasks.length)sections[1].append(el("p","هنوز تکلیفی ثبت نشده است."));
  if(onWork)sections[1].append(button("ورود به تکلیف‌ها",onWork));
  sections[2].append(el("p",num(done)+" از "+num(tasks.length)+" تکلیف تحویل شده است."));
  sections[3].append(link("شروع گفت‌وگو با استاد رضایی","index.html#lab"));
  root.append(header,nav,home,...sections);return root;
}
document.addEventListener("keydown",e=>{const search=document.querySelector(".student-search input");if(search&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();search.focus();}});

function studentGlitter(){
  if(document.querySelector(".student-glitter"))return;
  const layer=document.createElement("div");layer.className="student-glitter";layer.setAttribute("aria-hidden","true");
  for(let i=0;i<68;i++){const star=document.createElement("i");star.textContent=i%3?"✦":"·";
    star.style.cssText="left:"+(i*61%101)+"%;top:"+(i*37%101)+"%;--d:"+(5+i%8)+"s;--delay:-"+i%11+"s;font-size:"+(7+i%12)+"px";layer.append(star);}
  document.body.prepend(layer);
}
