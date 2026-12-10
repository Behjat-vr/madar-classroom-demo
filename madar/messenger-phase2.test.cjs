"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {spawn} = require("node:child_process");

// Minimal valid 1x1 PNG header + IHDR magic bytes
const validPngBase64 = Buffer.from([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52
]).toString("base64");

test("پیام‌رسان فاز ۲: پاسخ به پیام، ویرایش و حذف با تاریخچه، پیوست ایمن با magic-bytes، اعلان لحظه‌ای SSE و تماس انسانی تحت نظارت", async t => {
  const probe = http.createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "slvr-msg-p2-"));

  const child = spawn(process.execPath, [path.join(__dirname, "server.cjs")], {
    env: {...process.env, MADAR_PORT: String(port), MADAR_DATA_DIR: dataDir, CODESPACES: "false"},
    stdio: ["ignore", "pipe", "inherit"]
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, "exit");
      child.kill();
      await closed;
    }
    await fs.rm(dataDir, {recursive: true, force: true});
  });
  await Promise.race([once(child.stdout, "data"), once(child, "exit").then(() => { throw new Error("Server exited"); })]);

  const adminPass = (await fs.readFile(path.join(dataDir, "admin-first-login.txt"), "utf8")).split(/\r?\n/)[1];
  async function api(route, body, cookie) {
    const headers = {Origin: origin};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(origin + route, {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return {status: res.status, headers: res.headers, data: await res.json(), cookie: res.headers.get("set-cookie")?.split(";")[0] || null};
  }

  const adminCookie = (await api("/api/school/login", {username: "admin", password: adminPass})).cookie;
  const pass = "MsgP2Pass#2026!";
  for (const [username, name, role] of [
    ["teacher1", "معلم اول", "teacher"],
    ["student1", "سارا", "student"],
    ["student2", "آرش", "student"],
    ["parent1", "مریم", "parent"]
  ]) assert.equal((await api("/api/school/create-user", {username, name, role, password: pass}, adminCookie)).status, 200);

  const users = (await api("/api/school/dashboard", undefined, adminCookie)).data.users;
  const idOf = u => users.find(x => x.username === u).id;
  await api("/api/school/create-class", {name: "سوم الف", teacher: idOf("teacher1")}, adminCookie);
  const c1 = (await api("/api/school/dashboard", undefined, adminCookie)).data.classes[0].id;
  await api("/api/school/enroll", {classId: c1, student: idOf("student1")}, adminCookie);
  await api("/api/school/link-parent", {parent: idOf("parent1"), student: idOf("student1"), relation: "مادر"}, adminCookie);

  const t1Cookie = (await api("/api/school/login", {username: "teacher1", password: pass})).cookie;
  const s1Cookie = (await api("/api/school/login", {username: "student1", password: pass})).cookie;
  const s2Cookie = (await api("/api/school/login", {username: "student2", password: pass})).cookie;
  const p1Cookie = (await api("/api/school/login", {username: "parent1", password: pass})).cookie;

  const fam1 = `family:${idOf("parent1")}:${idOf("student1")}`;
  const grp1 = `group:${c1}`;
  const ch1 = `channel:${c1}`;

  // ۱. پیوست ایمن: رد SVG و magic-bytes جعلی، پذیرش PNG معتبر و دانلود محافظت‌شده
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages`, {
    text: "فایل مخرب", clientMessageId: "bad-svg",
    attachment: {filename: "x.svg", mime: "image/svg+xml", dataBase64: Buffer.from("<svg></svg>").toString("base64")}
  }, s1Cookie)).status, 422);

  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages`, {
    text: "PNG جعلی", clientMessageId: "bad-png",
    attachment: {filename: "fake.png", mime: "image/png", dataBase64: Buffer.from("not-a-png").toString("base64")}
  }, s1Cookie)).status, 422);

  const attMsg = await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages`, {
    text: "عکس تکلیفم", clientMessageId: "good-png",
    attachment: {filename: "homework.png", mime: "image/png", dataBase64: validPngBase64}
  }, s1Cookie);
  assert.equal(attMsg.status, 201);
  assert.ok(attMsg.data.message.attachment?.url);

  // عضو مجاز (teacher1) دانلود می‌کند، کاربر خارج از کلاس (student2) 403 می‌گیرد
  const dlOk = await fetch(origin + attMsg.data.message.attachment.url, {headers: {Cookie: t1Cookie}});
  assert.equal(dlOk.status, 200);
  assert.equal(dlOk.headers.get("content-type"), "image/png");
  assert.equal(dlOk.headers.get("x-content-type-options"), "nosniff");
  const dlDenied = await fetch(origin + attMsg.data.message.attachment.url, {headers: {Cookie: s2Cookie}});
  assert.equal(dlDenied.status, 403);

  // ۲. پاسخ به پیام مشخص (replyToMessageId) + رد پاسخ به پیام رشتهٔ دیگر
  const replyOk = await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages`, {
    text: "خیلی تمیز کشیدی!", clientMessageId: "rep-1", replyToMessageId: attMsg.data.message.id
  }, t1Cookie);
  assert.equal(replyOk.status, 201);
  assert.equal(replyOk.data.message.replyTo.id, attMsg.data.message.id);
  assert.equal(replyOk.data.message.replyTo.text, "عکس تکلیفم");

  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(fam1)}/messages`, {
    text: "پاسخ بین‌رشته‌ای", clientMessageId: "rep-bad", replyToMessageId: attMsg.data.message.id
  }, s1Cookie)).status, 400);

  // ۳. ویرایش پیام توسط فرستنده و حذف توسط ناظر (معلم کلاس)
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages/${attMsg.data.message.id}/edit`, {text: "تغییر غیرمجاز"}, t1Cookie)).status, 403);
  const edited = await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages/${attMsg.data.message.id}/edit`, {text: "عکس تکلیف ریاضی"}, s1Cookie);
  assert.equal(edited.status, 200);
  assert.equal(edited.data.message.edited, true);
  assert.equal(edited.data.editCount, 1);

  const delRes = await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages/${attMsg.data.message.id}/delete`, {}, t1Cookie);
  assert.equal(delRes.status, 200);
  assert.equal(delRes.data.deleted, true);
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages/${attMsg.data.message.id}/edit`, {text: "بعد از حذف"}, s1Cookie)).status, 409);

  // ۴. اعلان لحظه‌ای SSE (parent1 پیام student1 را زنده دریافت می‌کند)
  const sseAbort = new AbortController();
  const sseRes = await fetch(origin + "/api/school/messenger/events", {
    headers: {Cookie: p1Cookie},
    signal: sseAbort.signal
  });
  assert.equal(sseRes.status, 200);
  assert.ok(sseRes.headers.get("content-type").includes("text/event-stream"));
  const reader = sseRes.body.getReader();
  const decoder = new TextDecoder();
  // Read initial ": connected" comment
  await reader.read();

  const liveSend = await api(`/api/school/messenger/threads/${encodeURIComponent(fam1)}/messages`, {
    text: "سلام مامان، الان آنلاینم!", clientMessageId: "sse-1"
  }, s1Cookie);
  assert.equal(liveSend.status, 201);

  let sseChunk = "";
  for (let i = 0; i < 4 && !sseChunk.includes("event: message"); i++) {
    const {value} = await reader.read();
    sseChunk += decoder.decode(value, {stream: true});
  }
  sseAbort.abort();
  assert.ok(sseChunk.includes("event: message"));
  assert.ok(sseChunk.includes("سلام مامان، الان آنلاینم!"));
  assert.ok(sseChunk.includes('"isMine":false'));

  // ۵. تماس انسانی تحت نظارت (مجاز در family/teacher، ممنوع در channel)
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(ch1)}/call`, {action: "start"}, t1Cookie)).status, 403);
  const callStart = await api(`/api/school/messenger/threads/${encodeURIComponent(fam1)}/call`, {action: "start"}, p1Cookie);
  assert.equal(callStart.status, 200);
  assert.equal(callStart.data.status, "ringing");
  const callAccept = await api(`/api/school/messenger/threads/${encodeURIComponent(fam1)}/call`, {action: "accept", callId: callStart.data.callId}, s1Cookie);
  assert.equal(callAccept.status, 200);
  assert.equal(callAccept.data.status, "active");
  const callEnd = await api(`/api/school/messenger/threads/${encodeURIComponent(fam1)}/call`, {action: "end", callId: callStart.data.callId}, p1Cookie);
  assert.equal(callEnd.status, 200);
  assert.equal(callEnd.data.status, "ended");
});
