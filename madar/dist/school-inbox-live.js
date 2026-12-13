"use strict";

function mountLiveSchoolInbox({section, card, header, element, button, openTutor}) {
  const screen = element("div");
  screen.className = "talk-card school-inbox";
  screen.hidden = true;
  section.append(screen);
  const back = button("بازگشت به پیام‌ها");
  header.prepend(back);
  const root = "/api/school/messenger/threads";
  let generation = 0;
  let timer;
  function reset() {
    clearTimeout(timer);
    screen.replaceChildren();
    return ++generation;
  }
  function current(version) {
    return version === generation && !screen.hidden;
  }
  async function request(path, body) {
    const response = await fetch(root + path, body === undefined ? {cache:"no-store"} : {
      method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)
    });
    if (!response.ok) throw Object.assign(new Error(), {status:response.status});
    return response.json();
  }
  function errorMessage(error) {
    if (error.status === 401) return "برای دیدن پیام‌ها وارد حساب مدرسه شو.";
    if (error.status === 403) return "این گفت‌وگو برای حساب شما در دسترس نیست.";
    if (error.status === 429) return "کمی صبر کن و دوباره تلاش کن.";
    if (error.status === 422) return "متن پیام را بررسی کن.";
    return "ارتباط با مدرسه برقرار نشد. دوباره تلاش کن.";
  }
  function failure(error) {
    reset();
    const retry = button("بازخوانی فهرست پیام‌ها");
    retry.onclick = list;
    const tutor = button("گفت‌وگو با استاد رضایی");
    tutor.onclick = openTutor;
    screen.append(element("p",errorMessage(error)),retry,tutor);
    if (error.status === 401) {
      const link = element("a","ورود به مدرسه");
      link.href = "panel.html";
      screen.append(link);
    }
  }
  async function list() {
    const version = reset();
    card.hidden = true;
    screen.hidden = false;
    screen.append(element("h3","پیام‌های مدرسه"),element("p","در حال دریافت…"));
    try {
      const {threads} = await request("");
      if (!current(version)) return;
      const search = element("input");
      search.type = "search";
      search.placeholder = "جست‌وجوی گفت‌وگو";
      search.setAttribute("aria-label",search.placeholder);
      const rows = element("div");
      rows.className = "inbox-rows";
      const tutor = button("استاد رضایی · معلم خصوصی");
      tutor.onclick = openTutor;
      function filter() {
        rows.replaceChildren();
        const query = search.value.trim();
        if (tutor.textContent.includes(query)) rows.append(tutor);
        for (const thread of threads) {
          if (!thread.title.includes(query)) continue;
          const row = button("");
          row.dataset.thread = thread.id;
          const body = element("span");
          body.append(element("b",thread.title),element("small",thread.lastMessage?.text));
          row.append(body);
          if (thread.unreadCount) row.append(element("small",thread.unreadCount.toLocaleString("fa")+" خوانده‌نشده"));
          row.onclick = () => room(thread);
          rows.append(row);
        }
        if (!rows.childElementCount) rows.append(element("p","گفت‌وگویی پیدا نشد."));
      }
      screen.replaceChildren(element("h3","پیام‌های مدرسه"),search,rows);
      search.oninput = filter;
      filter();
      search.focus({preventScroll:true});
    } catch (error) { if (current(version)) failure(error); }
  }
  function room(thread) {
    const version = reset();
    const path = "/" + encodeURIComponent(thread.id);
    const exit = button("بازگشت به پیام‌ها");
    exit.onclick = list;
    const older = button("پیام‌های قبلی");
    older.hidden = true;
    const log = element("div");
    log.className = "talk-log";
    log.setAttribute("role","log");
    log.setAttribute("aria-label",thread.title);
    const status = element("small");
    status.setAttribute("role","status");
    screen.append(exit,element("h3",thread.title),older,log,status);
    exit.focus({preventScroll:true});
    let before = null, after = "", initial = true, busy = false, lastRead = 0;
    function show(message) {
      const row = element("div");
      row.className = "talk-row" + (message.isMine ? " user" : "");
      row.append(element("b",message.senderName),element("p",message.text));
      return row;
    }
    function handle(error) {
      if (!current(version)) return;
      if ([401,403].includes(error.status)) failure(error);
      else status.textContent = errorMessage(error);
    }
    older.onclick = async () => {
      older.disabled = true;
      try {
        const page = await request(path+"/messages?before="+encodeURIComponent(before));
        if (!current(version)) return;
        const height = log.scrollHeight;
        log.prepend(...page.messages.map(show));
        log.scrollTop += log.scrollHeight - height;
        before = page.nextCursor;
        older.hidden = !before;
      } catch (error) { handle(error); }
      finally { older.disabled = false; }
    };
    async function sync() {
      if (busy || !current(version)) return;
      busy = true;
      clearTimeout(timer);
      let delay = 2500;
      try {
        if (document.hidden) return;
        const page = await request(path+"/messages"+(after ? "?after="+encodeURIComponent(after) : ""));
        if (!current(version)) return;
        if (initial || !after) { before = page.nextCursor; older.hidden = !before; }
        const atBottom = log.scrollHeight-log.clientHeight-log.scrollTop < 36;
        log.append(...page.messages.map(show));
        if (initial || atBottom) log.scrollTop = log.scrollHeight;
        initial = false;
        const last = page.messages.at(-1);
        if (last) after = last.createdAt+":"+last.id;
        if (page.hasMore && after && page.nextCursor === after) delay = 0;
        const latestId = after ? Number(after.split(":")[1]) : 0;
        if (latestId > lastRead && !document.hidden) {
          await request(path+"/read",{lastReadMessageId:latestId});
          lastRead = latestId;
        }
      } catch (error) { handle(error); }
      finally {
        busy = false;
        if (current(version)) timer = setTimeout(sync,delay);
      }
    }
    if (thread.canPost) {
      const form = element("form");
      const field = element("textarea");
      field.maxLength = 1000;
      field.required = true;
      field.placeholder = "پیامت را بنویس…";
      field.setAttribute("aria-label","پیام برای "+thread.title);
      const send = button("ارسال");
      send.type = "submit";
      let pending;
      form.onsubmit = async event => {
        event.preventDefault();
        const text = field.value.trim();
        if (!text || send.disabled) return;
        if (pending?.text !== text) {
          const id = Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,"0")).join("");
          pending = {text,clientMessageId:id};
        }
        field.readOnly = send.disabled = true;
        try {
          await request(path+"/messages",pending);
          if (!current(version)) return;
          pending = null;
          field.value = "";
          status.textContent = "";
          await sync();
        } catch (error) { handle(error); }
        finally { field.readOnly = send.disabled = false; }
      };
      form.append(field,send);
      screen.append(form);
    } else screen.append(element("p","این کانال برای خواندن اطلاعیه‌های کلاس است."));
    sync();
  }
  back.onclick = list;
  screen.addEventListener("inbox-close",reset);
  window.addEventListener("pagehide",reset);
  window.addEventListener("pageshow",event=>{ if (event.persisted && !screen.hidden) list(); });
  return screen;
}
