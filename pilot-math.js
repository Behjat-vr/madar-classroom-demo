"use strict";
const pilotMath=(()=>{
 const fa=n=>String(n).replace(/\d/g,d=>"۰۱۲۳۴۵۶۷۸۹"[d]);
 const specs=[
  [[2,5],[3,7],[1,4],[4,9],[2,4,7],[3,1,6],[2,2,5],[5,4,9],[1,2,5],[2,3,7],[1,4,8],[3,2,9]],
  [[3,5],[4,7],[1,5],[2,9],[3,5,7],[4,2,6],[3,3,5],[5,3,9],[2,2,5],[3,3,7],[2,4,8],[2,5,9]]
 ];
 const frac=(a,b)=>fa(a)+"/"+fa(b);
 function form(index){
  return specs[index].map(([a,b,c],i)=>{
    if(i<4)return {skill:"خواندن",parts:[a,b],text:"چه کسری از نوار رنگ شده است؟",key:frac(a,b)};
    if(i<8)return {skill:"مقایسه",text:"از "+frac(a,c)+" و "+frac(b,c)+" کدام بزرگ‌تر است؟ اگر برابرند بنویس برابر.",key:a===b?"برابر":frac(Math.max(a,b),c)};
    return {skill:"جمع",text:frac(a,c)+" + "+frac(b,c)+" = ؟",key:frac(a+b,c)};
  });
 }
 function summary(rows){
   const sum=a=>a.reduce((n,x)=>n+x,0);
   const paired=rows.filter(r=>r.pre && r.post);
   const changes=paired.map(r=>sum(r.post)-sum(r.pre)).sort((a,b)=>a-b);
   const n=changes.length;
   return {enrolled:rows.length,paired:n,missing:rows.length-n,median:n?(changes[Math.floor((n-1)/2)]+changes[Math.floor(n/2)])/2:null,
     retention:rows.filter(r=>r.retention).length,both:rows.filter(r=>r.retention?.every(x=>x===1)).length,
     skills:[0,1,2].map((_,i)=>({pre:sum(paired.map(r=>r.pre[i])),post:sum(paired.map(r=>r.post[i]))}))};
 }
 return {form,summary};
})();
if(typeof module==="object"&&module.exports)module.exports=pilotMath;
