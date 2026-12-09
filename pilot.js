"use strict";
(()=>{
 const el=id=>document.getElementById(id), key="slvr.pilot.scores.v1";
 const skills=["خواندن","مقایسه","جمع"];
 const fa=n=>String(n).replace(/\d/g,c=>"۰۱۲۳۴۵۶۷۸۹"[c]);
 let rows=[];
 function valid(r){
   if(!r||!/^[-\w]{1,24}$/.test(r.id)||typeof r.id!=="string")return false;
   return ["pre","post","retention"].every(k=>r[k]===undefined || (Array.isArray(r[k]) && r[k].length===(k==="retention"?2:3) && r[k].every(v=>Number.isInteger(v)&&v>=0&&v<=(k==="retention"?1:4))));
 }
 function save(){try{localStorage.setItem(key,JSON.stringify(rows));return true;}catch{return false;}}
 try{const a=JSON.parse(localStorage.getItem(key));if(Array.isArray(a)&&a.every(valid))rows=a;}catch{}
 function stats(){
   const s=pilotMath.summary(rows);el("stats").textContent="اعضای ثبت‌شده: "+fa(s.enrolled)+" · آزمون‌های جفت‌شده: "+fa(s.paired)+" · فاقد یک یا هر دو آزمون: "+fa(s.missing)+" · میانه‌ی تغییر از ۱۲: "+(s.median===null?"هنوز قابل محاسبه نیست":fa(s.median))+" · حل هر دو مسئله‌ی یادداری: "+fa(s.both)+" از "+fa(s.retention)+" حاضر";
   el("skills").replaceChildren(...s.skills.map((v,i)=>{const li=document.createElement("li");li.textContent=skills[i]+"؛ مجموع نمره در افراد دارای دو آزمون: "+fa(v.pre)+" ← "+fa(v.post)+" از "+fa(4*s.paired);return li;}));
 }
 function paper(){
   const retention=el("sheet").value==="retention";
   const questions=retention?[{text:"نوار را به چهار قسمت مساوی تقسیم کن و سه‌چهارم را نشان بده. سپس جای آن را روی خط صفر تا یک علامت بزن.",key:"۳/۴ در سه قسمت از چهار قسمت مساوی و در سومین ربع خط."},{text:"دو نوار یک‌اندازه داریم. دو نهم و چهار نهم یک نوار روی هم چقدر می‌شود؟ علت را توضیح بده.",key:"شش نهم یا کسر هم‌ارز؛ اندازه‌ی هر قسمت ثابت می‌ماند."}]:pilotMath.form(Number(el("sheet").value));
   const h=document.createElement("h2");h.textContent=el("sheet").selectedOptions[0].textContent+" ریاضی سوم";
   const intro=document.createElement("p");intro.textContent="کد: ................   تاریخ: ................   پاسخ‌ها را بدون کمک استاد رضایی بنویس.";
   const list=document.createElement("ol");for(const q of questions){const li=document.createElement("li");li.textContent=q.text;if(q.parts){const bar=document.createElement("div");bar.className="sample-bar";for(let i=0;i<q.parts[1];i++){const cell=document.createElement("i");if(i<q.parts[0])cell.className="lit";bar.append(cell);}li.append(bar);}list.append(li);}
   el("paper").replaceChildren(h,intro,list);el("key").textContent=questions.map((q,i)=>fa(i+1)+") "+q.key).join("، ");
 }
 function fields(){
   const k=el("kind").value;const ls=k==="enroll"?[]:k==="retention"?["مسئله‌ی اول","مسئله‌ی دوم"]:skills;
   el("fields").replaceChildren(...ls.map(t=>{const label=document.createElement("label");label.textContent=t+" ";const inp=document.createElement("input");inp.type="number";inp.min=0;inp.max=k==="retention"?1:4;inp.required=true;label.append(inp);return label;}));
 }
 el("score").onsubmit=e=>{
   e.preventDefault();const id=el("code").value,k=el("kind").value;let r=rows.find(x=>x.id===id);
   if(!r){r={id};rows.push(r);}
   if(k!=="enroll")r[k]=[...el("fields").querySelectorAll("input")].map(x=>Number(x.value));
   el("status").textContent=save()?"ثبت شد.":"ذخیره‌ی مرورگر در دسترس نیست؛ فایل داده را دریافت کن.";stats();
 };
 el("sheet").onchange=paper;el("kind").onchange=fields;el("print").onclick=()=>window.print();
 el("export").onclick=()=>{const u=URL.createObjectURL(new Blob([JSON.stringify(rows,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=u;a.download="slvr-pilot.json";a.click();setTimeout(()=>URL.revokeObjectURL(u),1500);};
 el("import").onchange=async()=>{
   try{const f=el("import").files[0];if(!f||f.size>1_000_000)throw Error();const a=JSON.parse(await f.text());if(!Array.isArray(a)||!a.every(valid)||new Set(a.map(r=>r.id)).size!==a.length)throw Error();
   const existing=new Map(rows.map(r=>[r.id,r]));
   for(const r of a){const old=existing.get(r.id)||{id:r.id};for(const k of ["pre","post","retention"])if(old[k]&&r[k]&&String(old[k])!==String(r[k]))throw Error();existing.set(r.id,{...old,...r});}
   rows=[...existing.values()];el("status").textContent=save()?"داده‌ها ادغام شدند.":"داده در حافظه است؛ فایل را دریافت کن.";stats();
   }catch{el("status").textContent="فایل معتبر نیست یا با نمره‌ی ثبت‌شده تعارض دارد.";}
 };fields();paper();stats();
})();
