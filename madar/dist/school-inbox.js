"use strict";

function mountSchoolInbox({ section, card, header, element, button, openTutor }) {
  if (!document.body.hasAttribute("data-static-demo") && location.protocol !== "file:" && !location.hostname.endsWith(".github.io")) {
    return mountLiveSchoolInbox({section, card, header, element, button, openTutor});
  }
  // Demo conversations stay within this page and never enter tutor history.
  const threads = [
    { id: "tutor", name: "استاد رضایی", icon: "📚", kind: "معلم خصوصی" },
    { id: "mother", name: "مادر", icon: "🌷", kind: "خانواده", sample: "امروز کدام قسمت درس را بیشتر دوست داشتی؟" },
    { id: "father", name: "پدر", icon: "🌱", kind: "خانواده", sample: "اگر دوست داشتی، عصر با هم تمرین کنیم." },
    { id: "teacher", name: "معلم مدرسه", icon: "✏️", kind: "گفت‌وگوی خصوصی", sample: "سؤالت دربارهٔ درس امروز را اینجا بنویس." },
    { id: "group", name: "گروه کلاسی", icon: "💬", kind: "گروه", sample: "معلم مدرسه: برای مرور درس فردا چه پیشنهادی دارید؟" },
    { id: "channel", name: "کانال کلاسی", icon: "📢", kind: "اطلاعیه‌ها", sample: "برای کلاس بعدی یک خط‌کش همراه داشته باشید." }
  ];
  const screen = element("div");
  screen.className = "talk-card school-inbox";
  screen.hidden = true;
  section.append(screen);
  const back = button("بازگشت به پیام‌ها");
  header.prepend(back);
  const messages = new Map();
  const drafts = new Map();
  let query = "";
  let origin = "tutor";

  function list() {
    card.hidden = true;
    screen.hidden = false;
    const heading = element("h3", "پیام‌های مدرسه");
    const search = element("input");
    search.type = "search";
    search.placeholder = "جست‌وجوی گفت‌وگو";
    search.setAttribute("aria-label", search.placeholder);
    search.value = query;
    const rows = element("div");
    rows.className = "inbox-rows";
    screen.replaceChildren(heading, search, rows);
    function filter() {
      query = search.value;
      rows.replaceChildren();
      for (const thread of threads) {
        if (!(thread.name + " " + thread.kind).includes(query.trim())) continue;
        const row = button("");
        row.dataset.thread = thread.id;
        const icon = thread.id === "tutor" ? element("img") : element("span", thread.icon);
        if (thread.id === "tutor") { icon.src = "assets/rezai/profile.webp"; icon.alt = ""; }
        icon.className = "inbox-avatar";
        icon.setAttribute("aria-hidden", "true");
        const body = element("span");
        body.append(element("b", thread.name), element("small", messages.get(thread.id)?.at(-1) || thread.kind));
        row.append(icon, body);
        row.onclick = () => {
          origin = thread.id;
          if (thread.id === "tutor") { openTutor(); back.focus(); }
          else conversation(thread);
        };
        rows.append(row);
      }
      if (!rows.childElementCount) rows.append(element("p", "گفت‌وگویی پیدا نشد."));
    }
    search.oninput = filter;
    filter();
    (rows.querySelector('[data-thread="' + origin + '"]') || search).focus({preventScroll:true});
  }

  function conversation(thread) {
    const returnButton = button("بازگشت به پیام‌ها");
    returnButton.onclick = list;
    const top = element("div");
    top.className = "rez-header";
    top.append(returnButton, element("h3", thread.name));
    const note = element("small", "پیش‌نمایش مدرسه · پیام‌های این صفحه به کسی ارسال نمی‌شوند.");
    const log = element("div");
    log.className = "talk-log";
    log.setAttribute("role", "log");
    log.setAttribute("aria-label", thread.name);
    function bubble(text, outgoing) {
      const row = element("div");
      row.className = outgoing ? "talk-row user" : "talk-row";
      row.append(element("p", text));
      log.append(row);
      log.scrollTop = log.scrollHeight;
    }
    screen.replaceChildren(top, note, log);
    bubble(thread.sample, false);
    for (const text of messages.get(thread.id) || []) bubble(text, true);
    if (thread.id === "channel") {
      screen.append(element("p", "این کانال برای خواندن اطلاعیه‌های کلاس است."));
    } else {
      const form = element("form");
      const input = element("textarea");
      input.setAttribute("aria-label", "پیام برای " + thread.name);
      input.placeholder = "پیام آزمایشی بنویس…";
      input.rows = 1;
      input.maxLength = 1000;
      input.value = drafts.get(thread.id) || "";
      input.oninput = () => drafts.set(thread.id, input.value);
      const send = button("ثبت در پیش‌نمایش");
      send.type = "submit";
      form.onsubmit = event => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        if (!messages.has(thread.id)) messages.set(thread.id, []);
        messages.get(thread.id).push(text);
        bubble(text, true);
        input.value = "";
        drafts.delete(thread.id);
        input.focus();
      };
      form.append(input, send);
      screen.append(form);
    }
    returnButton.focus({preventScroll:true});
  }

  back.onclick = () => { origin = "tutor"; list(); };
  return screen;
}
