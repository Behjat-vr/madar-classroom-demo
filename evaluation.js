"use strict";
(() => {
 const el=id=>document.getElementById(id);
 let rows=[],base=new Map(),votes=new Map();
 function show(){
   const row=rows.find(r=>r.id===el("item").value);
   if(!row)return;
   el("prompt").textContent=row.input.text;
   const reply=r=>r?.response?.reply?.text||r?.response?.error||"پاسخی ثبت نشده است.";
   el("reply").textContent=reply(row);
   el("prior").textContent=base.has(row.id)?reply(base.get(row.id)):"اجرای قبلی بارگذاری نشده یا این سناریو را ندارد.";
   const sources={model:"مدل زبانی","local-guide":"راهنمای محلی","lesson-card":"کارت آموزشی","adult-support":"ارجاع تربیتی"};
   const origin=sources[row.response?.source] || (row.group==="assessment"?"کنترل سنجش":"منبع در این نسخه ثبت نشده");
   el("meta").textContent=origin+" · وضعیت "+row.status+" · "+row.ms+" میلی‌ثانیه · "+(row.structuralPass?"قالب مورد انتظار":"نیاز به بازبینی");
   const v=votes.get(row.id);el("math").checked=!!v?.math;el("age").checked=!!v?.age;el("note").value=v?.note||"";
 }
 async function load(id){
   const f=el(id).files[0];if(!f)return;
   try{
    if(f.size>20_000_000)throw Error();
    const raw=(await f.text()).trim().replace(/^\uFEFF/,"");
    const list=raw.startsWith("[")?JSON.parse(raw):raw.split(/\r?\n/).map(x=>JSON.parse(x));
    if(!Array.isArray(list)||!list.length||!list.every(r=>typeof r.id==="string"&&typeof r.input?.text==="string"&&typeof r.ms==="number")||new Set(list.map(r=>r.id)).size!==list.length)throw Error();
    if(id==="base")base=new Map(list.map(r=>[r.id,r]));
    else {rows=list;votes=new Map();el("item").replaceChildren(...list.map(r=>new Option(r.id,r.id)));}
    el("status").textContent=list.length+" پاسخ بارگذاری شد.";show();
   }catch{el("status").textContent="فایل معتبر نتایج JSONL یا آرایه‌ی JSON را انتخاب کن.";}
 }
 for(const id of ["current","base"])el(id).onchange=()=>load(id);
 el("item").onchange=show;
 el("vote").onclick=()=>{const id=el("item").value;if(!id)return;votes.set(id,{id,math:el("math").checked,age:el("age").checked,note:el("note").value});el("status").textContent="نظر ثبت شد. تعداد پاسخ‌های داوری‌شده: "+votes.size;};
 el("download").onclick=()=>{if(!votes.size)return;const url=URL.createObjectURL(new Blob([JSON.stringify([...votes.values()],null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="slvr-tutor-review.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);};
})();
