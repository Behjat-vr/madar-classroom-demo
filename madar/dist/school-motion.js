"use strict";
(() => {
  const controls="button:not(:disabled), a.start, a.cta, a.hero-tutor, a.school, a#enter, .staff-header nav > a:last-child";
  let pressed;
  let pointerId;
  document.addEventListener("pointerdown",event=>{
    if(event.pointerType!=="touch" || document.body.classList.contains("student-space"))return;
    const target=event.target.closest(controls);
    if(!target || pressed)return;
    pressed=target;
    pointerId=event.pointerId;
    pressed.classList.add("school-pressed");
  },{passive:true});
  function release(event){
    if(!pressed || pointerId!==event.pointerId)return;
    const target=pressed;
    pressed=null;
    requestAnimationFrame(()=>target.classList.remove("school-pressed"));
  }
  document.addEventListener("pointerup",release,{passive:true});
  document.addEventListener("pointercancel",release,{passive:true});
})();
