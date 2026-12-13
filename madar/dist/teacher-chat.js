"use strict";
(() => {
  const section = document.querySelector("[data-conversation]");
  if (!section) return;
  const practice = document.getElementById(section.dataset.conversation);
  const hostedEndpoint = location.protocol === "https:" && document.body.dataset.conversationApi;
  const endpoint = hostedEndpoint || "/api/tutor/conversation";
  const isStatic = !hostedEndpoint && (document.body.hasAttribute("data-static-demo") || location.hostname.endsWith(".github.io") || location.protocol === "file:");
  section.dataset.live = String(!isStatic);

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }
  function button(label) {
    const node = element("button",label);
    node.type = "button";
    return node;
  }

  const talk = button("گفت‌وگو با استاد رضایی");
  const train = button("تمرین و سنجش");
  const switcher = element("div");
  switcher.className = "talk-modes";
  switcher.append(talk,train);
  const card = element("div");
  card.className = "talk-card";
  const boardNote = element("p");
  boardNote.className = "talk-board";
  boardNote.hidden = true;
  const log = element("div");
  log.className = "talk-log";
  log.setAttribute("role","log");
  log.setAttribute("aria-label","گفت‌وگوی این جلسه");
  const form = element("form");
  const field = element("textarea");
  field.rows = 1;
  field.maxLength = 480;
  field.required = true;
  field.id = "teacher-question";
  field.placeholder = "پیامت را بنویس…";
  const label = element("label","حرف تو");
  label.htmlFor = field.id;
  const send = button("ارسال");
  send.type = "submit";
  const status = element("small");
  status.setAttribute("role","status");
  const note = element("small","پیام و شش رفت‌وبرگشت اخیر برای مدل فرستاده می‌شود. نام، شماره و نشانی را ننویس.");
  form.append(label,field,send,status,note);
  const name="استاد رضایی";
  function avatar(pose="profile"){const face=element("img");face.src="assets/rezai/"+pose+".webp";face.alt="";face.className="rez-avatar";face.setAttribute("aria-hidden","true");return face;}
  const header=element("div");header.className="rez-header";
  const identity=button("");identity.className="rez-profile-button";identity.setAttribute("aria-label","نمایش پروفایل استاد رضایی");
  const title=element("span"),presence=element("small","راهنمای آموزشی");
  presence.setAttribute("role","status");
  title.append(element("b",name),presence);const chatFace=avatar();identity.append(chatFace,title);
  function typing(active){
    presence.textContent=active?"در حال نوشتن…":"راهنمای آموزشی";
    chatFace.src="assets/rezai/"+(active?"typing":"profile")+".webp";
  }
  const dial=button("☎");dial.setAttribute("aria-label","تماس صوتی با استاد رضایی");dial.className="rez-phone";
  header.append(identity,dial);
  const profile=element("dialog"),call=element("dialog");
  for(const d of [profile,call]){d.className="rez-dialog";section.append(d);}
  profile.setAttribute("aria-label","پروفایل معلم");call.setAttribute("aria-label","تماس صوتی");
  const close=button("بستن"),fromProfile=button("☎ تماس صوتی");
  profile.append(avatar(),element("h2",name),element("small","دستیار آموزشی دیجیتال"),element("h3","دربارهٔ من"),element("p","با هم مسئله را قدم‌به‌قدم حل می‌کنیم. می‌توانی از من مثال بخواهی، تمرین بگیری یا دربارهٔ راه‌حل خودت حرف بزنی. 📚"),fromProfile,close);
  identity.onclick=()=>profile.showModal();close.onclick=()=>profile.close();
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  const callState=element("p"),mic=button("شروع صحبت"),hangup=button("پایان تماس");
  callState.setAttribute("role","status");call.append(avatar("headset"),element("h2",name),callState,mic,hangup);
  let recognition=null,voiceRequest=false,voiceLine="";
  function endVoice(){const r=recognition;recognition=null;r?.abort();voiceRequest=false;window.speechSynthesis?.cancel();}
  call.addEventListener("close",endVoice);hangup.onclick=()=>call.close();
  function openCall(){
    if(profile.open)profile.close();
    call.showModal();
    mic.disabled=!Recognition || !window.speechSynthesis || independent || !!active;
    callState.textContent=!Recognition || !window.speechSynthesis?"تماس صوتی در این مرورگر در دسترس نیست. از گفت‌وگوی متنی استفاده کن.":mic.disabled?"پس از پایان پاسخ یا سنجش دوباره تماس بگیر.":"برای ارسال یک پیام صوتی، شروع صحبت را بزن. مرورگر برای تشخیص گفتار به میکروفون دسترسی می‌خواهد.";
  }
  dial.onclick=openCall;fromProfile.onclick=openCall;
  mic.onclick=()=>{
    if(recognition){recognition.stop();return;}
    if(active || independent || Date.now()<retryUntil){callState.textContent="کمی بعد دوباره تلاش کن.";return;}
    window.speechSynthesis.cancel();
    const r=new Recognition();recognition=r;r.lang="fa-IR";r.interimResults=false;
    let received=false;
    r.onresult=async event=>{
      if(recognition!==r || !call.open || received)return;
      const transcript=event.results[0][0].transcript.trim().slice(0,480);if(!transcript)return;
      received=true;mic.disabled=true;voiceRequest=true;voiceLine="";field.value=transcript;
      callState.textContent="در انتظار پاسخ…";
      await submit(transcript,false);
      if(!call.open || !voiceRequest)return;
      voiceRequest=false;mic.disabled=false;
      if(!voiceLine){callState.textContent=status.textContent||"پاسخ دریافت نشد.";return;}
      const utterance=new SpeechSynthesisUtterance(voiceLine);utterance.lang="fa-IR";
      callState.textContent="پاسخ معلم: "+voiceLine;
      utterance.onerror=()=>{if(call.open)callState.textContent="پخش صدا در دسترس نیست. پاسخ معلم: "+voiceLine;};
      window.speechSynthesis.speak(utterance);
    };
    r.onerror=e=>{if(recognition===r && call.open)callState.textContent=e.error==="not-allowed"?"اجازهٔ میکروفون داده نشد. می‌توانی در چت بنویسی.":"صدا دریافت نشد. دوباره تلاش کن.";};
    r.onend=()=>{if(recognition===r){recognition=null;mic.textContent="شروع صحبت";if(!received && callState.textContent==="گوش می‌دهم…")callState.textContent="صدایی دریافت نشد.";}}
    try{r.start();mic.textContent="پایان صحبت";callState.textContent="گوش می‌دهم…";}catch{recognition=null;callState.textContent="میکروفون در دسترس نیست.";}
  };
  addEventListener("pagehide",()=>{if(call.open)call.close();endVoice();});
  card.append(header,boardNote,log,form);
  section.append(element("h2","با استاد رضایی حرف بزن"),switcher,card);

  const inbox = mountSchoolInbox({ section, card, header, element, button, openTutor: () => mode(true) });

  let history = [];
  let active = null;
  let independent = false;
  let availableBoard = null;
  let selectedBoard = null;
  let retryUntil = 0;
  let retryTimer;
  let queued = null;
  const workArea = element("div");
  card.insertBefore(workArea,form);
  const work = mountTeacherWork(workArea,text => {
    message("assistant",text);
    history = [...history,{role:"assistant",text}].slice(-12);
  },() => {selectedBoard = null; boardNote.hidden = true;});
  function message(who,text) {
    const row = element("div");
    row.className = "talk-row " + who;
    if(who==="assistant" && voiceRequest)voiceLine=text;
    const display=who==="assistant" && !/\p{Extended_Pictographic}/u.test(text)?"📚 "+text:text;
    row.append(element("p",display),element("time",new Date().toLocaleTimeString("fa-IR",{hour:"2-digit",minute:"2-digit"})));
    log.append(row);
    log.scrollTop = log.scrollHeight;
    return row;
  }
  function updateSend() {
    const text = field.value.trim();
    send.disabled = field.readOnly || (Date.now() < retryUntil && !work.accepts(text) && !work.localRequest(text));
  }
  function controls() {
    field.readOnly = independent || !!active;
    updateSend();
    work.setLocked(independent || !!active);
  }
  function countdown() {
    clearTimeout(retryTimer);
    const seconds = Math.ceil((retryUntil - Date.now()) / 1000);
    controls();
    if (seconds > 0) {
      status.textContent = "مدل مشغول است. " + seconds.toLocaleString("fa") + (queued
        ? " ثانیهٔ دیگر یک بار خودم دوباره می‌فرستم. برای لغو، متن را ویرایش کن یا به تمرین برگرد."
        : " ثانیه تا ارسال دوباره.");
      retryTimer = setTimeout(countdown,Math.min(1000,retryUntil - Date.now()));
      return;
    }
    const text = queued;
    queued = null;
    if (text && field.value.trim() === text && card.getClientRects().length && !document.hidden) submit(text,false);
    else status.textContent = "حالا می‌توانی پیامت را دوباره بفرستی.";
  }
  function cancelRetry() {
    if (!queued) return;
    queued = null;
    countdown();
  }
  function mode(chat) {
    if (chat && independent) return;
    if (!chat) cancelRetry();
    if (chat && card.hidden) {
      selectedBoard = availableBoard;
      boardNote.hidden = !selectedBoard;
      boardNote.textContent = selectedBoard ? "روی تخته • " + selectedBoard.description : "";
      work.showBoard(!!selectedBoard);
    }
    inbox.dispatchEvent(new Event("inbox-close"));
    inbox.hidden = true;
    card.hidden = !chat;
    practice.hidden = chat;
    talk.setAttribute("aria-pressed",String(chat));
    train.setAttribute("aria-pressed",String(!chat));
  }
  section.addEventListener("teacher-board", e => { availableBoard = e.detail; });
  section.addEventListener("teacher-exam", e => {
    independent = e.detail;
    talk.disabled = independent;
    if (independent) {
      active?.abort();
      mode(false);
    }
    controls();
  });
  talk.onclick = () => mode(true);
  train.onclick = () => mode(false);
  message("assistant","سلام، خوش اومدی! 👋 امروز دوست داری از کجا شروع کنیم؟ اگر توی کسرها گیر کردی، همون قسمت رو بگو تا با هم جلو بریم.");
  mode(!isStatic);
  if (isStatic) status.textContent = "این دمو تمرین و سنجش دارد. برای صحبت با استاد رضایی نسخهٔ سروری مدرسه را باز کن.";
  controls();

  async function submit(text,canRetry = true) {
    if (!text || active || independent) return;
    const localRequest = work.localRequest(text,selectedBoard?.skill);
    const useLocalRequest = localRequest && (isStatic || !history.length || Date.now() < retryUntil || /تحویل/.test(text));
    if (useLocalRequest || work.accepts(text)) {
      cancelRetry();
      message("user",text);
      history = [...history,{role:"user",text}].slice(-12);
      field.value = ""; status.textContent = "";
      typing(true);
      try {
        if (useLocalRequest) await localRequest();
        else await work.handle(text);
      } finally { typing(false); }
      return;
    }
    if (isStatic) { status.textContent = "برای تمرین یا تکلیف، موضوع و دکمهٔ آن را انتخاب کن."; return; }
    if (Date.now() < retryUntil) return;
    const externalBoard = selectedBoard;
    const board = externalBoard || work.board();
    const controller = new AbortController();
    active = controller;
    typing(true);
    const timeout = setTimeout(() => controller.abort(),23000);
    controls();
    const row = message("user",text);
    let delivered = false;
    status.textContent = "";
    try {
      const body = {text,history,activities:true,editor:{...work.settings(),board:!!document.getElementById("lab-skill")}};
      if (board) body.practice = {skill:board.skill,round:board.round,phase:board.phase};
      const response = await fetch(endpoint,{
        method:"POST", headers:{"Content-Type":"application/json"},
        signal:controller.signal, body:JSON.stringify(body),
        credentials:hostedEndpoint ? "omit" : "same-origin",redirect:"error"
      });
      const data = await response.json();
      controller.signal.throwIfAborted();
      if (!response.ok || !data.reply?.text) {
        if (localRequest && data.error === "conversation-unavailable") {
          work.setLocked(false);
          await localRequest();
          delivered = true; field.value = ""; status.textContent = "";
          return;
        }
        const delay = Number(data.retryIn) || (data.reason === "provider-503" ? 3 : 0);
        if (delay > 0) {
          retryUntil = Date.now() + delay * 1000;
          if (canRetry && delay <= 65 && !card.hidden && !independent) queued = text;
          countdown();
        } else {
          const errors = {
            "daily-quota":"سهمیهٔ رایگان گفت‌وگوی امروز تمام شد. تمرین و سنجش در دسترس است و فردا می‌توانی دوباره با استاد رضایی حرف بزنی.",
            "personal-info":"اطلاعات تماس را بردار و دوباره بفرست.",
            "independent-assessment":"سنجش مستقل کارگاه جمع کسرها هنوز باز است. پس از پایان آن می‌توانی پیامت را بفرستی.",
            "offline":"اتصال مدل در پنل مدیر مدرسه به تنظیم نیاز دارد. پیامت در کادر مانده است."
          };
          status.textContent = errors[data.error] || "مدل پاسخ نداد. می‌توانی همین پیام را دوباره بفرستی.";
        }
        return;
      }
      history = [...history,{role:"user",text},{role:"assistant",text:data.reply.text}].slice(-12);
      message("assistant",data.reply.text);
      delivered = true;
      if (field.value.trim() === text) field.value = "";
      if (data.reply.activity) {
        work.setLocked(false);
        if (data.reply.activity.kind === "settings") work.configure(data.reply.activity);
        else if (data.reply.activity.kind === "revise") await work.revise(data.reply.activity.count,data.reply.activity.days);
        else if (data.reply.activity.kind === "board") work.openBoard(data.reply.activity.mode,data.reply.activity.skill);
        else await work.task(data.reply.activity.kind,data.reply.activity.skill,data.reply.activity.count,data.reply.activity.days);
      } else if (board && data.source === "model") {
        if (externalBoard) section.dispatchEvent(new CustomEvent("teacher-guidance",{detail:externalBoard}));
        else await work.guidance(board);
      }
      status.textContent = "";
    } catch {
      status.textContent = "پاسخ به دستت نرسید. پیامت در کادر مانده و می‌توانی دوباره بفرستی.";
    } finally {
      clearTimeout(timeout);
      typing(false);
      if (!delivered) row.remove();
      active = null;
      controls();
      if (!card.hidden) field.focus({preventScroll:true});
    }
  }
  form.onsubmit = e => { e.preventDefault(); submit(field.value.trim()); };
  field.addEventListener("input",() => {cancelRetry();updateSend();});
  field.onkeydown = e => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  };
  section.addEventListener("teacher-question", e => {
    if (isStatic || independent || !availableBoard) return;
    e.preventDefault();
    mode(true);
    if (active || field.value.trim()) {
      status.textContent = active ? "پاسخ پیام قبلی در راه است. سؤالت روی تخته می‌ماند." : "یک پیام در کادر گفت‌وگو داری. سؤالت هم روی تخته مانده است.";
      return;
    }
    field.value = e.detail.text;
    e.detail.transferred = true;
    submit(e.detail.text);
  });
})();
