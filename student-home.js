"use strict";
function studentHome({name,tasks,lessons,onWork,studio="lesson-studio.html",demo=false}){
  function el(tag,text,cls){const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;}
  function link(label,href,cls="glass-action"){const a=el("a",label,cls);a.href=href;return a;}
  const num=n=>n.toLocaleString("fa-IR");
  const home=el("section",null,"crystal-home"),hero=el("div",null,"crystal-hero"),info=el("div",null,"crystal-info");
  const pending=tasks.filter(t=>!t.submitted).sort((a,b)=>a.due-b.due),done=tasks.length-pending.length;
  const lesson=lessons[0],task=pending[0];
  info.append(el("span",demo?"پیش‌نمایش دانش‌آموز":"کلاس من","crystal-tag"),el("p",name+" جان، به کلاس هوشمند خوش آمدی 👋"),el("h2",lesson?.title||task?.title||"کلاس هوشمند من"),el("p",lesson?.goal||task?.className||"از اینجا وارد درس‌ها شو یا با استاد رضایی گفت‌وگو کن."));
  const actions=el("div",null,"crystal-actions");
  actions.append(link(lesson?"ادامهٔ یادگیری ◁":"ورود به درس‌ها ◁",studio,"glass-action bright"),link("گفت‌وگو با معلم","index.html#lab"));
  info.append(actions);const art=el("div",null,"crystal-art"),img=el("img");img.src="assets/student-guide.webp";img.alt="معلم کلاس هوشمند کنار لپ‌تاپ";art.append(img);hero.append(info,art);
  const grid=el("div",null,"crystal-grid"),plan=el("section",null,"crystal-card"),progress=el("section",null,"crystal-card");
  plan.append(el("h3","برنامهٔ یادگیری"),el("p",task?"تکلیف بعدی · "+task.title:"تکلیف تحویل‌نداده‌ای نداری."));
  if(task?.due)plan.append(el("small","موعد تحویل · "+new Date(task.due).toLocaleDateString("fa-IR")));
  const work=el("button","مشاهدهٔ تکلیف‌ها","glass-action");work.type="button";work.onclick=onWork;plan.append(work);
  progress.append(el("h3","پیشرفت من"),el("p",num(done)+" از "+num(tasks.length)+" تکلیف تحویل شده"));
  if(tasks.length){const bar=el("progress");bar.max=tasks.length;bar.value=done;bar.setAttribute("aria-label","نسبت تکلیف‌های تحویل‌شده");progress.append(bar);}
  progress.append(el("small",tasks.length?"بر اساس تحویل‌های ثبت‌شده در مدرسه":"با ثبت اولین تکلیف، پیشرفتت اینجا دیده می‌شود."));
  grid.append(plan,progress);home.append(hero,grid);return home;
}
function studentGlitter(){
  if(document.querySelector(".student-glitter"))return;
  const layer=document.createElement("div");layer.className="student-glitter";layer.setAttribute("aria-hidden","true");
  for(let i=0;i<68;i++){const star=document.createElement("i");star.textContent=i%3?"✦":"·";
    star.style.cssText="left:"+(i*61%101)+"%;top:"+(i*37%101)+"%;--d:"+(5+i%8)+"s;--delay:-"+i%11+"s;font-size:"+(7+i%12)+"px";layer.append(star);}
  document.body.prepend(layer);
}
