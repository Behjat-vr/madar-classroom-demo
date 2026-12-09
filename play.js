"use strict";
(() => {
  const toy=document.querySelector("#toy"), feeling=document.querySelector("#feeling"), portrait=document.querySelector("#portrait");
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  const colors={mint:"#72ddf7",lilac:"#b388eb",peach:"#fdc5f5"};
  const ball={x:156,y:348,vx:0,vy:0,angle:0};
  let mood="happy", backdrop="mint", gaze={x:0,y:0}, drag=null, last=0, excited=0, animation=0;
  const clip=(n,a,b)=>Math.max(a,Math.min(b,n));
  function ellipse(c,x,y,rx,ry,fill,rotation=0){
    c.beginPath();c.ellipse(x,y,rx,ry,rotation,0,Math.PI*2);c.fillStyle=fill;c.fill();
  }
  function star(c,x,y,r){
    c.save();c.translate(x,y);c.rotate(-.16);
    c.beginPath();
    for(let i=0;i<10;i++){const a=i*Math.PI/5-Math.PI/2, d=i%2?r*.52:r;c.lineTo(Math.cos(a)*d,Math.sin(a)*d);}
    c.closePath();c.lineJoin="round";c.lineWidth=r*.16;c.strokeStyle="#987693";c.stroke();c.fillStyle="#ca9ec4";c.fill();
    ellipse(c,-r*.15,-r*.2,r*.18,r*.08,"#b8eefb",-.5);c.restore();
  }
  const teacherPortraits={};
  for(const [expression,pose] of Object.entries({happy:"welcome",curious:"thinking",sleepy:"calm"})){
    const portrait=new Image();teacherPortraits[expression]=portrait;
    portrait.onload=still;portrait.src="assets/rezai/"+pose+".webp";
  }
  function drawTeacher(c,x,y,scale,expression,t,look){
    const teacherPortrait=teacherPortraits[expression]||teacherPortraits.happy;
    if(!teacherPortrait.naturalWidth)return;
    c.save();c.translate(x,y);c.scale(scale,scale);
    if(!reduced.matches)c.rotate((look.x||0)*.015);
    const height=244,width=height*teacherPortrait.naturalWidth/teacherPortrait.naturalHeight;
    c.drawImage(teacherPortrait,-width/2,-height,width,height);
    if(expression!=="happy"){c.font="26px sans-serif";c.fillStyle="#b388eb";c.fillText(expression==="curious"?"؟":"✦",width*.27,-height*.79);}
    c.restore();
  }
  function shadow(c,x,y,w,h){
    c.save();c.translate(x,y);c.scale(w,h);
    const grad=c.createRadialGradient(0,0,0,0,0,1);grad.addColorStop(0,"#333b6066");grad.addColorStop(1,"#333b6000");
    ellipse(c,0,0,1,1,grad);c.restore();
  }
  function yarn(c){
    c.save();c.translate(ball.x,ball.y);
    c.beginPath();c.moveTo(-15,18);c.bezierCurveTo(-40,38,-55,8,-74,28);c.bezierCurveTo(-82,41,-98,37,-100,33);
    c.strokeStyle="#987693";c.lineWidth=3;c.stroke();
    c.rotate(ball.angle);const g=c.createRadialGradient(-12,-16,2,3,7,34);
    g.addColorStop(0,"#e4b1dc");g.addColorStop(.65,"#ca9ec4");g.addColorStop(1,"#987693");
    ellipse(c,0,0,31,31,g);c.clip();c.lineWidth=2.2;
    for(let i=-5;i<7;i++){c.beginPath();c.moveTo(-40,i*7);c.quadraticCurveTo(-4,i*7+27,40,i*7-4);c.strokeStyle=i%2?"#b18aab":"#e4b1dc";c.stroke();}
    c.rotate(.95);for(let i=0;i<5;i++){c.beginPath();c.moveTo(-31,i*5-15);c.quadraticCurveTo(2,i*5+5,31,i*5-15);c.strokeStyle="#e4b1dc";c.lineWidth=3;c.stroke();}
    c.restore();
  }
  function context(canvas,w,h){
    const c=canvas.getContext("2d");const scale=Math.min(canvas.width/w,canvas.height/h);
    c.setTransform(scale,0,0,scale,(canvas.width-w*scale)/2,(canvas.height-h*scale)/2);return c;
  }
  function frame(t){
    const dt=Math.min((t-last)/16.67,2);last=t;
    if(!drag){ball.vy+=.46*dt;ball.x+=ball.vx*dt;ball.y+=ball.vy*dt;
      if(ball.y>=350){ball.y=350;ball.vy=Math.abs(ball.vy)>1.6?-Math.abs(ball.vy)*.62:0;ball.vx*=Math.pow(.965,dt);}
      if(ball.y<36){ball.y=36;ball.vy=Math.abs(ball.vy);}
      if(ball.x<39||ball.x>561){ball.x=clip(ball.x,39,561);ball.vx*=-.75;}
      ball.angle+=ball.vx*.012*dt;
    }
    const c=context(toy,600,440);
    const bg=c.createLinearGradient(0,0,0,440);bg.addColorStop(0,"#333b60");bg.addColorStop(.72,"#262c48");bg.addColorStop(1,"#1a1d30");
    c.fillStyle=bg;c.fillRect(-600,-500,1800,1450);
    c.save();c.globalAlpha=.35;c.strokeStyle="#67c7de";c.lineWidth=1;
    for(let y=285;y<520;y+=28){c.beginPath();c.moveTo(-100,y);c.lineTo(750,y);c.stroke();}
    for(let x=-600;x<1100;x+=65){c.beginPath();c.moveTo(300+(x-300)*.45,285);c.lineTo(x,510);c.stroke();}c.restore();
    c.save();c.translate(106,110);c.rotate(-.12);c.strokeStyle="#9ce7f9";c.fillStyle="#b8eefb";c.lineWidth=2;
    c.beginPath();c.arc(0,0,30,0,2*Math.PI);c.moveTo(-30,0);c.lineTo(30,0);c.moveTo(0,-30);c.lineTo(0,30);c.stroke();
    c.beginPath();c.moveTo(0,0);c.arc(0,0,27,-Math.PI/2,0);c.fill();c.restore();
    c.save();c.translate(488,116);c.rotate(.12);c.font="italic 29px Georgia";c.textAlign="center";c.fillStyle="#aaebfa";
    c.fillText("3",0,-6);c.fillRect(-13,0,26,2);c.fillText("5",0,28);c.restore();
    star(c,128,203,12);star(c,459,218,10);
    shadow(c,320,333,155,28);shadow(c,ball.x,374,39,8);
    const look=(drag||t<excited)?{x:clip((ball.x-313)/100,-1,1),y:clip((ball.y-200)/100,-1,1)}:gaze;
    drawTeacher(c,312,318,1.14,t<excited?"curious":mood,t,look);yarn(c);
    if(!document.hidden)animation=requestAnimationFrame(frame);
  }
  function still(){
    const f=context(feeling,380,215);f.clearRect(-600,-500,1800,1450);
    shadow(f,190,196,105,14);drawTeacher(f,190,190,.81,mood,0,gaze);
    const p=context(portrait,400,400);p.fillStyle=colors[backdrop];p.fillRect(0,0,400,400);
    star(p,59,61,17);star(p,332,105,11);shadow(p,204,330,132,22);drawTeacher(p,201,321,1.17,mood,0,{x:0,y:0});
  }
  function resize(){for(const canvas of [toy,feeling]){const r=canvas.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2);canvas.width=Math.max(1,Math.round(r.width*d));canvas.height=Math.max(1,Math.round(r.height*d));}still();}
  new ResizeObserver(resize).observe(toy);new ResizeObserver(resize).observe(feeling);
  function point(e){const r=toy.getBoundingClientRect(),s=Math.min(r.width/600,r.height/440);return {x:(e.clientX-r.left-(r.width-600*s)/2)/s,y:(e.clientY-r.top-(r.height-440*s)/2)/s};}
  document.addEventListener("pointermove",e=>{const r=toy.getBoundingClientRect();gaze={x:clip((e.clientX-r.left-r.width/2)/170,-1,1),y:clip((e.clientY-r.top-r.height*.45)/130,-1,1)};});
  toy.addEventListener("pointerdown",e=>{const p=point(e);if(Math.hypot(p.x-ball.x,p.y-ball.y)>48)return;toy.setPointerCapture(e.pointerId);drag={id:e.pointerId,time:e.timeStamp};ball.vx=ball.vy=0;});
  toy.addEventListener("pointermove",e=>{if(drag?.id!==e.pointerId)return;const p=point(e),d=Math.max(8,e.timeStamp-drag.time);ball.vx=clip((p.x-ball.x)*16/d,-22,22);ball.vy=clip((p.y-ball.y)*16/d,-22,22);ball.x=clip(p.x,39,561);ball.y=clip(p.y,36,350);drag.time=e.timeStamp;});
  function release(e){if(drag?.id===e.pointerId){drag=null;excited=performance.now()+2000;}}
  toy.addEventListener("pointerup",release);toy.addEventListener("pointercancel",release);
  function toss(){if(drag)return;ball.vx=ball.x<300?8:-8;ball.vy=-14;excited=performance.now()+2200;}
  document.querySelector("#throw").onclick=toss;
  toy.onkeydown=e=>{if(e.code==="Space"||e.key==="Enter"){e.preventDefault();toss();}};
  function picker(id,attribute,choose){document.querySelector(id).onclick=e=>{const b=e.target.closest("button");if(!b)return;for(const opt of b.parentNode.children)opt.setAttribute("aria-pressed",String(opt===b));choose(b.dataset[attribute]);still();};}
  picker("#choices","mood",v=>{mood=v;excited=0;});picker("#colors","color",v=>{backdrop=v;});
  document.querySelector("#save").onclick=()=>{still();portrait.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="madar-rezai-"+mood+".png";a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);document.querySelector("#status").textContent="پرتره برای دانلود آماده شد.";});};
  const chapters=new IntersectionObserver(entries=>{
    for(const entry of entries) if(entry.isIntersecting){
      entry.target.classList.add("arrived");chapters.unobserve(entry.target);
    }
  },{threshold:.16});
  document.querySelectorAll(".chapter").forEach(section=>chapters.observe(section));
  document.addEventListener("visibilitychange",()=>{cancelAnimationFrame(animation);if(!document.hidden){last=performance.now();animation=requestAnimationFrame(frame);}});
  resize();animation=requestAnimationFrame(frame);
})();
