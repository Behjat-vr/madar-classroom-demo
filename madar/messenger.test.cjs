"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {spawn} = require("node:child_process");

test("پیام‌رسان مدرسه (دو خانواده و دو کلاس): ارسال دوطرفه، جداسازی، کانال فقط‌خواندنی، یکتایی هم‌زمان، صفحه‌بندی، خوانده‌نشده، لغو عضویت و محدودیت نرخ", async t => {
  const probe = http.createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(),"slvr-messenger-"));

  const child = spawn(process.execPath,[path.join(__dirname,"server.cjs")],{
    env:{
      ...process.env,
      MADAR_PORT:String(port),
      MADAR_DATA_DIR:dataDir,
      CODESPACES:"false"
    },
    stdio:["ignore","pipe","inherit"]
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child,"exit");
      child.kill();
      await closed;
    }
    await fs.rm(dataDir,{recursive:true,force:true});
  });
  await Promise.race([once(child.stdout,"data"),once(child,"exit").then(() => { throw new Error("Server exited"); })]);

  const adminPass = (await fs.readFile(path.join(dataDir,"admin-first-login.txt"),"utf8")).split(/\r?\n/)[1];
  async function api(route,body,cookie,customOrigin = origin) {
    const headers = {Origin:customOrigin};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(origin + route,{
      method:body === undefined ? "GET" : "POST",
      headers,
      body:body === undefined ? undefined : JSON.stringify(body)
    });
    return {status:res.status,data:await res.json(),cookie:res.headers.get("set-cookie")?.split(";")[0] || null};
  }

  // ساخت ۲ کلاس و ۲ خانواده
  const adminCookie = (await api("/api/school/login",{username:"admin",password:adminPass})).cookie;
  const pass = "MsgPass#2026!";
  for (const [username,name,role] of [
    ["teacher1","استاد رضایی‌نیا","teacher"],
    ["teacher2","استاد کریمی","teacher"],
    ["student1","سارا","student"],
    ["student2","آرش","student"],
    ["parent1","مریم","parent"],
    ["parent2","علی","parent"]
  ]) assert.equal((await api("/api/school/create-user",{username,name,role,password:pass},adminCookie)).status,200);

  const users = (await api("/api/school/dashboard",undefined,adminCookie)).data.users;
  const idOf = u => users.find(x => x.username === u).id;
  await api("/api/school/create-class",{name:"سوم الف",teacher:idOf("teacher1")},adminCookie);
  await api("/api/school/create-class",{name:"سوم ب",teacher:idOf("teacher2")},adminCookie);
  const classes = (await api("/api/school/dashboard",undefined,adminCookie)).data.classes;
  const c1 = classes.find(c => c.teacher_id === idOf("teacher1")).id;
  const c2 = classes.find(c => c.teacher_id === idOf("teacher2")).id;

  await api("/api/school/enroll",{classId:c1,student:idOf("student1")},adminCookie);
  await api("/api/school/enroll",{classId:c2,student:idOf("student2")},adminCookie);
  await api("/api/school/link-parent",{parent:idOf("parent1"),student:idOf("student1"),relation:"مادر"},adminCookie);
  await api("/api/school/link-parent",{parent:idOf("parent2"),student:idOf("student2")},adminCookie); // بدون نسبت -> «والد»

  const t1Cookie = (await api("/api/school/login",{username:"teacher1",password:pass})).cookie;
  const t2Cookie = (await api("/api/school/login",{username:"teacher2",password:pass})).cookie;
  const s1Cookie = (await api("/api/school/login",{username:"student1",password:pass})).cookie;
  const s2Cookie = (await api("/api/school/login",{username:"student2",password:pass})).cookie;
  const p1Cookie = (await api("/api/school/login",{username:"parent1",password:pass})).cookie;
  const p2Cookie = (await api("/api/school/login",{username:"parent2",password:pass})).cookie;

  const fam1 = `family:${idOf("parent1")}:${idOf("student1")}`;
  const fam2 = `family:${idOf("parent2")}:${idOf("student2")}`;
  const grp1 = `group:${c1}`;
  const grp2 = `group:${c2}`;
  const ch1 = `channel:${c1}`;
  const ch2 = `channel:${c2}`;
  const tch1 = `teacher:${idOf("teacher1")}:${idOf("student1")}`;

  // ۱. بررسی نشست و همان‌مبدأ
  assert.equal((await api("/api/school/messenger/threads")).status,401);
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages`,{text:"سلام",clientMessageId:"m0"},s1Cookie,"https://evil.example")).status,403);

  // ۲. بررسی فهرست رشته‌ها و نسبت خانوادگی («مادر · مریم» در برابر پیش‌فرض «والد · علی»)
  const s1Threads = (await api("/api/school/messenger/threads",undefined,s1Cookie)).data.threads;
  assert.equal(s1Threads.find(x => x.id === fam1).title,"مادر · مریم");
  assert.equal(s1Threads.find(x => x.id === ch1).canPost,false);
  assert.equal(s1Threads.find(x => x.id === grp1).canPost,true);
  assert.ok(!s1Threads.some(x => x.id === fam2 || x.id === grp2 || x.id === ch2));

  const s2Threads = (await api("/api/school/messenger/threads",undefined,s2Cookie)).data.threads;
  assert.equal(s2Threads.find(x => x.id === fam2).title,"والد · علی");

  // ۳. جداسازی کامل خانواده و کلاس (403 forbidden)
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(fam2)}/messages`,undefined,s1Cookie)).status,403);
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(grp2)}/messages`,{text:"نفوذ",clientMessageId:"x1"},s1Cookie)).status,403);
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(fam2)}/messages`,undefined,p1Cookie)).status,403);
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages`,undefined,p1Cookie)).status,403);
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(ch1)}/messages`,{text:"اطلاعیه جعلی",clientMessageId:"x2"},t2Cookie)).status,403);

  // ۴. کانال فقط‌خواندنی برای دانش‌آموز/والد (403 read-only) ولی قابل‌نوشتن برای معلم مسئول و مدیر
  const s1ChPost = await api(`/api/school/messenger/threads/${encodeURIComponent(ch1)}/messages`,{text:"سلام کانال",clientMessageId:"c-s1"},s1Cookie);
  assert.equal(s1ChPost.status,403);
  assert.deepEqual(s1ChPost.data,{error:"read-only"});
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(ch1)}/messages`,{text:"سلام",clientMessageId:"c-p1"},p1Cookie)).status,403);

  const t1ChPost = await api(`/api/school/messenger/threads/${encodeURIComponent(ch1)}/messages`,{text:"فردا آزمون کسر داریم.",clientMessageId:"c-t1"},t1Cookie);
  assert.equal(t1ChPost.status,201);
  const adminChPost = await api(`/api/school/messenger/threads/${encodeURIComponent(ch1)}/messages`,{text:"اطلاعیهٔ مدیریت مدرسه",clientMessageId:"c-adm"},adminCookie);
  assert.equal(adminChPost.status,201);

  // دانش‌آموز و والد متصل می‌توانند کانال را بخوانند
  const s1ChRead = await api(`/api/school/messenger/threads/${encodeURIComponent(ch1)}/messages`,undefined,s1Cookie);
  assert.equal(s1ChRead.status,200);
  assert.equal(s1ChRead.data.messages.length,2);
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(ch1)}/messages`,undefined,p1Cookie)).data.messages.length,2);

  // ۵. ارسال دوطرفه در خانواده + نادیده‌گرفتن senderId جعلی + اعتبارسنجی متن
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(fam1)}/messages`,{text:"   ",clientMessageId:"e1"},s1Cookie)).status,422);
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(fam1)}/messages`,{text:"الف".repeat(1001),clientMessageId:"e2"},s1Cookie)).status,422);

  const fMsg1 = await api(`/api/school/messenger/threads/${encodeURIComponent(fam1)}/messages`,{
    text:"سلام مامان، تمرینم تمام شد.",clientMessageId:"fam-1",senderId:idOf("admin")
  },s1Cookie);
  assert.equal(fMsg1.status,201);
  assert.equal(fMsg1.data.message.senderId,idOf("student1"));
  assert.equal(fMsg1.data.message.isMine,true);

  const fMsg2 = await api(`/api/school/messenger/threads/${encodeURIComponent(fam1)}/messages`,{
    text:"آفرین دخترم!",clientMessageId:"fam-2"
  },p1Cookie);
  assert.equal(fMsg2.status,201);

  // ۶. درخواست تکراری هم‌زمان با clientMessageId یکسان -> دقیقاً ۱ پیام
  const race = await Promise.all([1,2,3,4,5].map(() =>
    api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages`,{
      text:"پیام یکتا در گروه",clientMessageId:"race-unique-1"
    },s1Cookie)
  ));
  assert.equal(race.filter(r => r.status === 201).length,1);
  assert.equal(race.filter(r => r.status === 200 && r.data.deduplicated === true).length,4);
  const uniqueIds = new Set(race.map(r => r.data.message.id));
  assert.equal(uniqueIds.size,1);

  // ۷. صفحه‌بندی پایدار با before=cursor و همگام‌سازی جدید با after=cursor
  for (let i = 1; i <= 6; i++) {
    const r = await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages`,{
      text:"پیام گروه شماره " + i,clientMessageId:"pg-" + i
    },i % 2 === 0 ? t1Cookie : s1Cookie);
    assert.equal(r.status,201);
  }
  // اکنون ۷ پیام در grp1 داریم (1 + 6)
  const page1 = (await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages?limit=3`,undefined,t1Cookie)).data;
  assert.equal(page1.messages.length,3);
  assert.equal(page1.hasMore,true);
  assert.ok(page1.nextCursor);

  const page2 = (await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages?before=${encodeURIComponent(page1.nextCursor)}&limit=3`,undefined,t1Cookie)).data;
  assert.equal(page2.messages.length,3);
  assert.equal(page2.hasMore,true);

  const page3 = (await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages?before=${encodeURIComponent(page2.nextCursor)}&limit=3`,undefined,t1Cookie)).data;
  assert.equal(page3.messages.length,1);
  assert.equal(page3.hasMore,false);
  assert.equal(page3.nextCursor,null);

  const allPagedIds = [...page3.messages, ...page2.messages, ...page1.messages].map(m => m.id);
  assert.equal(new Set(allPagedIds).size,7);
  for (let i = 1; i < allPagedIds.length; i++) assert.ok(allPagedIds[i] > allPagedIds[i - 1]);

  // polling با after=cursor پس از ارسال ۲ پیام تازه
  const latestBeforePoll = page1.messages.at(-1);
  const pollCursor = `${latestBeforePoll.createdAt}:${latestBeforePoll.id}`;
  await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages`,{text:"تازه ۱",clientMessageId:"poll-1"},s1Cookie);
  await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages`,{text:"تازه ۲",clientMessageId:"poll-2"},s1Cookie);
  const polled = (await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages?after=${encodeURIComponent(pollCursor)}&limit=10`,undefined,t1Cookie)).data;
  assert.equal(polled.messages.length,2);
  assert.equal(polled.messages[0].text,"تازه ۱");
  assert.equal(polled.messages[1].text,"تازه ۲");

  // ۸. شمار خوانده‌نشده و نشانگر فقط رو‌به‌جلو (read receipt)
  const t1ListBefore = (await api("/api/school/messenger/threads",undefined,t1Cookie)).data.threads;
  const grp1Before = t1ListBefore.find(x => x.id === grp1);
  assert.equal(grp1Before.unreadCount,2); // دو پیام تازه از s1 که بعد از آخرین پیام خود t1 آمده‌اند

  const readUpToLast = await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/read`,{lastReadMessageId:polled.messages[1].id},t1Cookie);
  assert.equal(readUpToLast.status,200);
  assert.equal(readUpToLast.data.unreadCount,0);

  // تلاش برای عقب‌بردن نشانگر خواندن نباید اثر کند
  const readBackward = await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/read`,{lastReadMessageId:page3.messages[0].id},t1Cookie);
  assert.equal(readBackward.status,200);
  assert.equal(readBackward.data.lastReadMessageId,polled.messages[1].id);
  assert.equal(readBackward.data.unreadCount,0);

  // ۹. لغو عضویت در کلاس و قطع ارتباط خانوادگی -> قطع فوری دسترسی (403)
  await api("/api/school/unenroll",{classId:c1,student:idOf("student1")},adminCookie);
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(grp1)}/messages`,undefined,s1Cookie)).status,403);
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(ch1)}/messages`,undefined,s1Cookie)).status,403);
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(tch1)}/messages`,undefined,s1Cookie)).status,403);

  await api("/api/school/unlink-parent",{parent:idOf("parent1"),student:idOf("student1")},adminCookie);
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(fam1)}/messages`,undefined,s1Cookie)).status,403);
  assert.equal((await api(`/api/school/messenger/threads/${encodeURIComponent(fam1)}/messages`,undefined,p1Cookie)).status,403);

  // ۱۰. محدودیت نرخ روی ارسال پیام (بیش از ۳۰ پیام در دقیقه -> 429 rate)
  let hitRate = false;
  for (let i = 0; i < 32; i++) {
    const r = await api(`/api/school/messenger/threads/${encodeURIComponent(fam2)}/messages`,{
      text:"پیام نرخ " + i,clientMessageId:"rate-" + i
    },s2Cookie);
    if (r.status === 429) {
      assert.deepEqual(r.data,{error:"rate"});
      hitRate = true;
      break;
    }
  }
  assert.equal(hitRate,true);
});
