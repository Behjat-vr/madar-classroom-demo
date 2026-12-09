"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {spawn} = require("node:child_process");

test("ثبت‌نام با دعوت مدرسه، تراکنش اتمیک، استفادهٔ هم‌زمان، جلوگیری از دستکاری نقش، ورود و خروج و محدودیت نرخ", async t => {
  const probe = http.createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(),"slvr-register-"));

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
  async function api(route,body,cookie) {
    const headers = {Origin:origin};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(origin + route,{
      method:body === undefined ? "GET" : "POST",
      headers,
      body:body === undefined ? undefined : JSON.stringify(body)
    });
    return {status:res.status,data:await res.json(),cookie:res.headers.get("set-cookie")?.split(";")[0] || null};
  }

  // ورود مدیر و ساخت دو معلم و دو کلاس
  const adminLogin = await api("/api/school/login",{username:"admin",password:adminPass});
  assert.equal(adminLogin.status,200);
  const adminCookie = adminLogin.cookie;
  const pass = "SchoolPass#2026!";

  // مدیر نمی‌تواند دعوت برای نقش admin صادر کند
  assert.equal((await api("/api/school/create-invite",{role:"admin"},adminCookie)).status,400);

  // ۱. صدور دعوت معلم توسط مدیر و ثبت‌نام معلم
  const t1Invite = await api("/api/school/create-invite",{role:"teacher"},adminCookie);
  assert.equal(t1Invite.status,201);
  assert.equal(t1Invite.data.role,"teacher");
  assert.ok(typeof t1Invite.data.inviteCode === "string" && t1Invite.data.inviteCode.length >= 16);

  // فهرست دعوت‌ها هرگز کد دعوت یا هش آن را افشا نمی‌کند
  const invList = await api("/api/school/invites",undefined,adminCookie);
  assert.equal(invList.status,200);
  assert.equal(invList.data.invites.length,1);
  assert.equal(invList.data.invites[0].inviteCode,undefined);
  assert.equal(invList.data.invites[0].code_hash,undefined);
  assert.equal(invList.data.invites[0].status,"active");

  // خطاهای اعتبارسنجی ثبت‌نام بدون سوزاندن دعوت
  assert.deepEqual(
    await api("/api/school/register",{inviteCode:"bad-code-12345",name:"معلم",username:"teacher_a",password:pass}),
    {status:422,data:{error:"invalid-invite"},cookie:null}
  );
  assert.deepEqual(
    await api("/api/school/register",{inviteCode:t1Invite.data.inviteCode,name:"معلم",username:"ab",password:pass}),
    {status:422,data:{error:"username-format"},cookie:null}
  );
  assert.deepEqual(
    await api("/api/school/register",{inviteCode:t1Invite.data.inviteCode,name:"معلم",username:"teacher_a",password:"short"}),
    {status:422,data:{error:"password-length"},cookie:null}
  );
  assert.deepEqual(
    await api("/api/school/register",{inviteCode:t1Invite.data.inviteCode,name:"معلم",username:"admin",password:pass}),
    {status:409,data:{error:"username-taken"},cookie:null}
  );

  // ثبت‌نام موفق معلم با تلاش برای دستکاری نقش به admin (باید نادیده گرفته شود)
  const t1Reg = await api("/api/school/register",{
    inviteCode:t1Invite.data.inviteCode,name:"استاد اول",username:"teacher_a",password:pass,role:"admin"
  });
  assert.equal(t1Reg.status,201);
  assert.deepEqual(t1Reg.data,{ok:true});
  assert.ok(t1Reg.cookie && t1Reg.cookie.startsWith("madar_session="));

  // دسترسی فوری به داشبورد با کوکی ثبت‌نام و اطمینان از نقش teacher (نه admin)
  const t1Dash = await api("/api/school/dashboard",undefined,t1Reg.cookie);
  assert.equal(t1Dash.status,200);
  assert.equal(t1Dash.data.user.role,"teacher");
  assert.equal(t1Dash.data.user.username,"teacher_a");

  // استفادهٔ دوباره از همان کد دعوت رد می‌شود
  const reuse = await api("/api/school/register",{inviteCode:t1Invite.data.inviteCode,name:"نفر دوم",username:"teacher_b",password:pass});
  assert.equal(reuse.status,422);
  assert.deepEqual(reuse.data,{error:"invalid-invite"});

  // ساخت کلاس برای معلم اول و معلم دوم
  await api("/api/school/create-user",{username:"teacher_other",name:"معلم دوم",role:"teacher",password:pass},adminCookie);
  const adminDash1 = await api("/api/school/dashboard",undefined,adminCookie);
  const t1Id = adminDash1.data.users.find(u => u.username === "teacher_a").id;
  const t2Id = adminDash1.data.users.find(u => u.username === "teacher_other").id;
  await api("/api/school/create-class",{name:"سوم الف",teacher:t1Id},adminCookie);
  await api("/api/school/create-class",{name:"سوم ب",teacher:t2Id},adminCookie);
  const classes = (await api("/api/school/dashboard",undefined,adminCookie)).data.classes;
  const class1Id = classes.find(c => c.teacher_id === t1Id).id;
  const class2Id = classes.find(c => c.teacher_id === t2Id).id;

  // ۲. محدودیت صدور دعوت برای معلم (فقط دانش‌آموز/والد کلاس خودش؛ نه معلم و نه کلاس دیگر)
  assert.equal((await api("/api/school/create-invite",{role:"teacher"},t1Reg.cookie)).status,403);
  assert.equal((await api("/api/school/create-invite",{role:"student",classId:class2Id},t1Reg.cookie)).status,403);

  const sInvite = await api("/api/school/create-invite",{role:"student",classId:class1Id},t1Reg.cookie);
  assert.equal(sInvite.status,201);
  assert.equal(sInvite.data.classId,class1Id);

  // ۳. آزمون استفادهٔ هم‌زمان از یک کد دعوت (۵ درخواست هم‌زمان -> دقیقاً ۱ موفق و ۴ خطای 422)
  const raceResults = await Promise.all([1,2,3,4,5].map(i =>
    api("/api/school/register",{
      inviteCode:sInvite.data.inviteCode,
      name:"سارا " + i,
      username:"sara_race_" + i,
      password:pass,
      role:"teacher",
      classId:class2Id
    })
  ));
  const winners = raceResults.filter(r => r.status === 201);
  const losers = raceResults.filter(r => r.status === 422 && r.data.error === "invalid-invite");
  assert.equal(winners.length,1);
  assert.equal(losers.length,4);

  // بررسی اتصال درست دانش‌آموز به کلاس ۱ (و نه کلاس ۲)
  const studentCookie = winners[0].cookie;
  const studentDash = await api("/api/school/dashboard",undefined,studentCookie);
  assert.equal(studentDash.status,200);
  assert.equal(studentDash.data.user.role,"student");
  const studentId = studentDash.data.user.id;
  const adminDash2 = await api("/api/school/dashboard",undefined,adminCookie);
  assert.ok(adminDash2.data.enrollment.some(e => e.class_id === class1Id && e.student_id === studentId));
  assert.ok(!adminDash2.data.enrollment.some(e => e.class_id === class2Id && e.student_id === studentId));

  // دانش‌آموز اجازهٔ صدور دعوت ندارد
  assert.equal((await api("/api/school/create-invite",{role:"student",classId:class1Id},studentCookie)).status,403);

  // ۴. صدور دعوت والد متصل به فرزند مجاز و ثبت‌نام والد
  const pInvite = await api("/api/school/create-invite",{role:"parent",studentId},t1Reg.cookie);
  assert.equal(pInvite.status,201);
  const pReg = await api("/api/school/register",{
    inviteCode:pInvite.data.inviteCode,name:"مادر سارا",username:"parent_sara",password:pass
  });
  assert.equal(pReg.status,201);
  const pDash = await api("/api/school/dashboard",undefined,pReg.cookie);
  assert.equal(pDash.status,200);
  assert.equal(pDash.data.user.role,"parent");
  assert.deepEqual(pDash.data.children.map(c => c.id),[studentId]);

  // ۵. ابطال دعوت (revoke-invite) باعث ردشدن آن با 422 invalid-invite می‌شود
  const revokedInv = await api("/api/school/create-invite",{role:"student",classId:class1Id},t1Reg.cookie);
  assert.equal((await api("/api/school/revoke-invite",{id:revokedInv.data.id},t1Reg.cookie)).status,200);
  const revAttempt = await api("/api/school/register",{
    inviteCode:revokedInv.data.inviteCode,name:"باطل",username:"revoked_user",password:pass
  });
  assert.equal(revAttempt.status,422);
  assert.deepEqual(revAttempt.data,{error:"invalid-invite"});

  // ۶. خروج (logout) نشست را سمت سرور باطل می‌کند و ورود مجدد (login) کار می‌کند
  const out = await api("/api/school/logout",{},pReg.cookie);
  assert.equal(out.status,200);
  const afterOut = await api("/api/school/dashboard",undefined,pReg.cookie);
  assert.equal(afterOut.status,401);
  assert.deepEqual(afterOut.data,{error:"session"});

  const relogin = await api("/api/school/login",{username:"parent_sara",password:pass});
  assert.equal(relogin.status,200);
  assert.equal((await api("/api/school/dashboard",undefined,relogin.cookie)).status,200);

  // ۷. محدودیت نرخ روی /api/school/register -> 429 rate
  let hitRate = false;
  for (let i = 0; i < 22; i++) {
    const res = await api("/api/school/register",{inviteCode:"rate-check-code",name:"تست",username:"rateuser" + i,password:pass});
    if (res.status === 429) {
      assert.deepEqual(res.data,{error:"rate"});
      hitRate = true;
      break;
    }
  }
  assert.equal(hitRate,true);
});
