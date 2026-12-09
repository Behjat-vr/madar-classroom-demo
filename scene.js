"use strict";
(() => {
 const room=document.getElementById("room"),player=document.getElementById("player"),enter=document.getElementById("enter");
 let x=50,y=80,near;
 try{const p=JSON.parse(sessionStorage.getItem("slvr.room"));if(Array.isArray(p)&&p.every(Number.isFinite))[x,y]=p;}catch{}
 function move(a,b){
   x=Math.min(95,Math.max(5,a));y=Math.min(94,Math.max(18,b));player.style.left=x+"%";player.style.top=y+"%";
   try{sessionStorage.setItem("slvr.room",JSON.stringify([x,y]));}catch{}
   const hit=Math.hypot((x-50)*1.5,y-32)<20;
   if(near!==hit){near=hit;enter.hidden=!near;document.getElementById("position").textContent=near?"به استاد رضایی رسیدی. برای شروع، ورود را بزن.":"استاد رضایی کنار تخته منتظر توست.";}
 }
 room.onpointerdown=e=>{const r=room.getBoundingClientRect();move((e.clientX-r.left)*100/r.width,(e.clientY-r.top)*100/r.height);room.focus();};
 room.onkeydown=e=>{const arrows={ArrowDown:[0,5],ArrowUp:[0,-5],ArrowLeft:[-4,0],ArrowRight:[4,0]};
   if(arrows[e.key]){e.preventDefault();move(x+arrows[e.key][0],y+arrows[e.key][1]);}
   else if(near && ["Enter","e","E"].includes(e.key))enter.click();
 };
 move(x,y);
})();
