"use strict";
const {DatabaseSync} = require("node:sqlite");
const {randomBytes, scryptSync, timingSafeEqual, createHash} = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const tutor = require("./dist/tutor-engine.js");
const {sendSafetyAlert} = require("./notifications.cjs");
const day = 86_400_000;
const roles = ["admin","teacher","parent","student"];
const encode = value => createHash("sha256").update(value).digest("hex");
function passwordHash(password) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + scryptSync(password,salt,64).toString("hex");
}
function matches(password,stored) {
  const [salt,hash] = stored.split(":");
  return timingSafeEqual(scryptSync(password,salt,64),Buffer.from(hash,"hex"));
}
function need(ok,code="invalid",status=400) {
  if (!ok) throw Object.assign(new Error(code),{status});
}
function label(value,limit=100) {
  const text = typeof value === "string" ? value.trim() : "";
  need(text && text.length <= limit);
  return text;
}
function validPassword(value,status=400) {
  need(typeof value === "string" && value.length >= 12 && value.length <= 128,"password-length",status);
  return value;
}
function validUsername(value,status=400) {
  const username = typeof value === "string" ? value.trim().toLowerCase() : "";
  need(/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username),"username-format",status);
  return username;
}
const activeUser = "SELECT id, username, name, role FROM users WHERE id=? AND active=1";

const intakeFields = {
  admin:["اولویت شما برای مدیریت مدرسه چیست؟","کدام گزارش مدرسه را بیشتر پیگیری می‌کنید؟"],
  teacher:["دوست دارید کلاس روی کدام مهارت تمرکز کند؟","برای مرور درس چه نوع تمرینی ترجیح می‌دهید؟"],
  parent:["دوست دارید فرزندتان در چه مهارتی پیشرفت کند؟","در گزارش فرزندتان بیشتر دنبال چه چیزی هستید؟"],
  student:["دوست داری چه چیزی یاد بگیری؟","با چه چیزی بهتر یاد می‌گیری؛ تصویر، مثال یا تمرین؟"]
};
function createSchool({origin,json,bodyFrom,checkModel,intakeReply,isOnline,chooseReferenceTool,generateLesson}) {
  const stateDir = path.resolve(process.env.MADAR_DATA_DIR || path.join(__dirname,"..",".madar"));
  fs.mkdirSync(stateDir,{recursive:true});
  const auditPath = path.join(stateDir,"audit.jsonl");
  const audit = (event,meta={}) => {
    try {
      const safe = {ts:new Date().toISOString(),event};
      for (const [k,v] of Object.entries(meta)) {
        if (!/pass|secret|token|hash|code/i.test(k) && v !== undefined) safe[k] = v;
      }
      fs.appendFileSync(auditPath,JSON.stringify(safe)+"\n",{mode:0o600});
    } catch { /* Never block request on audit I/O. */ }
  };
  const csvCell = value => {
    let s = String(value ?? "").replace(/\r?\n/g," ");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g,'""') + '"';
  };
  const db = new DatabaseSync(path.join(stateDir,"school.sqlite"));
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS intake_profiles(user_id INTEGER PRIMARY KEY REFERENCES users(id), answers TEXT NOT NULL, revision INTEGER NOT NULL);
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS classes(id INTEGER PRIMARY KEY, name TEXT NOT NULL, teacher_id INTEGER NOT NULL REFERENCES users(id));
    CREATE TABLE IF NOT EXISTS enrollment(class_id INTEGER REFERENCES classes(id), student_id INTEGER REFERENCES users(id), PRIMARY KEY(class_id,student_id));
    CREATE TABLE IF NOT EXISTS family(parent_id INTEGER REFERENCES users(id), student_id INTEGER REFERENCES users(id), PRIMARY KEY(parent_id,student_id));
    CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id), title TEXT NOT NULL, note TEXT NOT NULL, due INTEGER NOT NULL, skill INTEGER NOT NULL CHECK(skill BETWEEN 0 AND 2));
    CREATE TABLE IF NOT EXISTS deliveries(task_id INTEGER REFERENCES tasks(id), student_id INTEGER REFERENCES users(id), due INTEGER NOT NULL, answer TEXT, submitted INTEGER, correct INTEGER, feedback TEXT NOT NULL DEFAULT '', PRIMARY KEY(task_id,student_id));
    CREATE TABLE IF NOT EXISTS invites(id INTEGER PRIMARY KEY, code_hash TEXT UNIQUE NOT NULL, role TEXT NOT NULL CHECK(role IN ('teacher','parent','student')), class_id INTEGER REFERENCES classes(id), student_id INTEGER REFERENCES users(id), created_by INTEGER NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER, used_by INTEGER REFERENCES users(id));
    CREATE INDEX IF NOT EXISTS invites_creator ON invites(created_by,created_at);
  `);
  const sql = command => db.prepare(command);
  db.exec(require("./studio-schema.cjs").content);
  const studioDB = {transaction(fn){
    db.exec("BEGIN IMMEDIATE");
    try{const result=fn();db.exec("COMMIT");return result;}
    catch(error){db.exec("ROLLBACK");throw error;}
  },all:(q,v)=>sql(q).all(...v),run:(q,v)=>sql(q).run(...v).changes};
  const reference = require("./reference-store.cjs").referenceStore(db);
  const pendingGuidance=new Map();
  if (!sql("SELECT id FROM users WHERE role='admin'").get()) {
    const boot = path.join(stateDir,"admin-first-login.txt");
    const first = fs.existsSync(boot) ? fs.readFileSync(boot,"utf8").split(/\r?\n/)[1] : randomBytes(18).toString("base64url");
    if (!fs.existsSync(boot)) fs.writeFileSync(boot,"admin\n"+first+"\n",{flag:"wx",mode:0o600});
    sql("INSERT INTO users(username,name,role,hash) VALUES(?,?,?,?)").run("admin","مدیر مدار","admin",passwordHash(first));
  }
  const dummyHash = passwordHash(randomBytes(18).toString("base64url"));
  const secureCookie = typeof origin === "string" && origin.startsWith("https://") ? "; Secure" : "";
  const cookie = token => "madar_session="+token+"; Path=/; HttpOnly; SameSite=Strict"+secureCookie+"; Max-Age="+(token ? 43200 : 0);
  const getToken = req => /(?:^|;\s*)madar_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || "")?.[1];
  const makeSession = (res,id) => {
    const token = randomBytes(32).toString("hex");
    sql("DELETE FROM sessions WHERE expires<?").run(Date.now());
    sql("INSERT INTO sessions VALUES(?,?,?)").run(encode(token),id,Date.now()+day/2);
    res.setHeader("Set-Cookie",cookie(token));
  };
  const rateBuckets = new Map();
  const clientIp = req => String(req.socket?.remoteAddress || "local");
  const checkRate = (scope,key,limit=20) => {
    const now = Date.now();
    const bucketKey = scope + ":" + key;
    if (rateBuckets.size > 500) {
      for (const [k,list] of rateBuckets) {
        const fresh = list.filter(t => t >= now - 60_000);
        if (fresh.length) rateBuckets.set(k,fresh); else rateBuckets.delete(k);
      }
    }
    const list = (rateBuckets.get(bucketKey) || []).filter(t => t >= now - 60_000);
    need(list.length < limit,"rate",429);
    list.push(now);
    rateBuckets.set(bucketKey,list);
  };
  const visibleDeliveries = `
    SELECT t.id, t.title, t.note, t.skill, c.name AS className, d.student_id AS studentId, u.name AS student,
           d.due, d.submitted, d.correct, d.feedback, d.answer
    FROM deliveries d JOIN tasks t ON t.id=d.task_id JOIN classes c ON c.id=t.class_id
    JOIN users u ON u.id=d.student_id`;
  const teacherTask = (id,teacher) => sql("SELECT t.* FROM tasks t JOIN classes c ON c.id=t.class_id WHERE t.id=? AND c.teacher_id=?").get(id,teacher);
  function dashboard(user) {
    if (user.role === "admin") return {
      user, users:sql("SELECT id,username,name,role,active FROM users ORDER BY id").all(),
      classes:sql("SELECT c.id,c.name,c.teacher_id,u.name AS teacher FROM classes c JOIN users u ON u.id=c.teacher_id ORDER BY c.id").all(),
      enrollment:sql("SELECT e.class_id,c.name AS className,e.student_id,u.name AS student FROM enrollment e JOIN classes c ON c.id=e.class_id JOIN users u ON u.id=e.student_id").all(),
      family:sql("SELECT f.parent_id,p.name AS parent,f.student_id,s.name AS student FROM family f JOIN users p ON p.id=f.parent_id JOIN users s ON s.id=f.student_id").all(),
      deliveries:sql("SELECT COUNT(*) AS assigned,COUNT(submitted) AS submitted FROM deliveries").get()
    };
    if (user.role === "teacher") return {
      user,
      classes:sql("SELECT id,name FROM classes WHERE teacher_id=?").all(user.id),
      roster:sql("SELECT c.name AS className,u.name AS student FROM enrollment e JOIN classes c ON c.id=e.class_id JOIN users u ON u.id=e.student_id WHERE c.teacher_id=? ORDER BY c.id,u.name").all(user.id),
      tasks:sql(visibleDeliveries+" WHERE c.teacher_id=? ORDER BY t.id DESC,u.name").all(user.id)
    };
    if (user.role === "parent") return {
      user, children:sql("SELECT u.id,u.name FROM family f JOIN users u ON u.id=f.student_id WHERE f.parent_id=? AND u.active=1").all(user.id),
      tasks:sql(visibleDeliveries+" JOIN family f ON f.student_id=u.id WHERE f.parent_id=? AND u.active=1 ORDER BY t.id DESC").all(user.id)
    };
    return {user,tasks:sql(visibleDeliveries+" WHERE d.student_id=? ORDER BY t.id DESC").all(user.id)};
  }
  const commands = {
    admin: {
      "create-user": b => {
        need(roles.includes(b.role) && b.role !== "admin");
        const username = label(b.username,40).toLowerCase();
        need(/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username),"username-format");
        need(!sql("SELECT id FROM users WHERE username=?").get(username),"username-taken",409);
        sql("INSERT INTO users(username,name,role,hash) VALUES(?,?,?,?)").run(username,label(b.name),b.role,passwordHash(validPassword(b.password)));
      },
      "create-class": b => {
        need(sql(activeUser).get(b.teacher)?.role === "teacher");
        sql("INSERT INTO classes(name,teacher_id) VALUES(?,?)").run(label(b.name),b.teacher);
      },
      "enroll": b => {
        need(sql("SELECT id FROM classes WHERE id=?").get(b.classId) && sql(activeUser).get(b.student)?.role === "student");
        sql("INSERT OR IGNORE INTO enrollment VALUES(?,?)").run(b.classId,b.student);
      },
      "link-parent": b => {
        need(sql(activeUser).get(b.parent)?.role === "parent" && sql(activeUser).get(b.student)?.role === "student");
        sql("INSERT OR IGNORE INTO family VALUES(?,?)").run(b.parent,b.student);
      },
      "unlink-parent": b => { sql("DELETE FROM family WHERE parent_id=? AND student_id=?").run(b.parent,b.student); },
      "set-active": b => {
        const user = sql("SELECT role FROM users WHERE id=?").get(b.id);
        need(user && user.role !== "admin" && typeof b.active === "boolean");
        sql("UPDATE users SET active=? WHERE id=?").run(Number(b.active),b.id);
        if (!b.active) sql("DELETE FROM sessions WHERE user_id=?").run(b.id);
      },
      "reset-password": b => {
        const user = sql("SELECT role FROM users WHERE id=?").get(b.id);
        need(user && user.role !== "admin");
        sql("UPDATE users SET hash=? WHERE id=?").run(passwordHash(validPassword(b.password)),b.id);
        sql("DELETE FROM sessions WHERE user_id=?").run(b.id);
      }
    },
    teacher: {
      "publish": (b,user) => {
        need(sql("SELECT id FROM classes WHERE id=? AND teacher_id=?").get(b.classId,user.id),"forbidden",403);
        need(Number.isSafeInteger(b.due) && b.due > Date.now() && b.due <= Date.now()+365*day,"due");
        need(Number.isInteger(b.skill) && !!tutor.skills[b.skill]);
        const targets = sql("SELECT e.student_id FROM enrollment e JOIN users u ON u.id=e.student_id WHERE e.class_id=? AND u.active=1").all(b.classId);
        need(targets.length,"empty-class");
        const title = label(b.title);
        const note = b.note?.trim() ? label(b.note,400) : "";
        db.exec("BEGIN IMMEDIATE");
        try {
          const task = sql("INSERT INTO tasks(class_id,title,note,due,skill) VALUES(?,?,?,?,?)").run(b.classId,title,note,b.due,b.skill).lastInsertRowid;
          for (const target of targets) sql("INSERT INTO deliveries(task_id,student_id,due) VALUES(?,?,?)").run(task,target.student_id,b.due);
          db.exec("COMMIT");
        } catch (error) { db.exec("ROLLBACK"); throw error; }
      },
      "extend": (b,user) => {
        need(teacherTask(b.task,user.id),"forbidden",403);
        need(Number.isInteger(b.days) && b.days >= 1 && b.days <= 7);
        const result = sql("UPDATE deliveries SET due=MAX(due,?)+? WHERE task_id=? AND student_id=? AND submitted IS NULL").run(Date.now(),b.days*day,b.task,b.student);
        need(result.changes,"already-submitted",409);
      },
      "feedback": (b,user) => {
        need(teacherTask(b.task,user.id),"forbidden",403);
        const result = sql("UPDATE deliveries SET feedback=? WHERE task_id=? AND student_id=? AND submitted IS NOT NULL").run(label(b.text,400),b.task,b.student);
        need(result.changes,"not-submitted",409);
      }
    },
    student: {
      "submit": (b,user) => {
        const task = sql("SELECT t.id,t.skill,d.submitted FROM tasks t JOIN deliveries d ON d.task_id=t.id WHERE t.id=? AND d.student_id=?").get(b.task,user.id);
        need(task,"forbidden",403);
        if (task.submitted) return;
        const answer = label(b.answer,100);
        const result = tutor.completeClasswork(tutor.classwork(task.skill,task.id+user.id),answer);
        need(result,"answer-format");
        sql("UPDATE deliveries SET answer=?,submitted=?,correct=? WHERE task_id=? AND student_id=? AND submitted IS NULL").run(answer,Date.now(),Number(result.correct),task.id,user.id);
      }
    }
  };
  function currentUser(req){
    const token=getToken(req);
    return token && sql("SELECT u.id,u.username,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.active=1").get(encode(token),Date.now());
  }
  function studioActorFor(u) {
    const classes = u.role==="teacher" ? sql("SELECT id,name FROM classes WHERE teacher_id=?").all(u.id) :
      sql("SELECT c.id,c.name FROM classes c JOIN enrollment e ON c.id=e.class_id WHERE e.student_id=?").all(u.id);
    return {role:u.role,owner:String(u.id),name:u.name,children:u.role==="parent"?sql("SELECT student_id FROM family WHERE parent_id=?").all(u.id).map(r=>String(r.student_id)):[],classes};
  }
  async function school(req,res,url) {
    try {
      const get = req.method === "GET", post = req.method === "POST";
      if (!get) need(post && req.headers.origin === origin && /^application\/json(?:;|$)/i.test(req.headers["content-type"] || ""),"origin",403);
      const route = url.pathname.slice("/api/school/".length);
      let body;
      if (post) {
        body = await bodyFrom(req,["studio","agent-tools"].includes(route) ? 32768 : 12000);
        need(body && typeof body === "object" && !Array.isArray(body));
      }
      if (route === "login" && post) {
        const username = label(body.username,40).toLowerCase();
        checkRate("login",clientIp(req) + ":" + username,20);
        const password = validPassword(body.password);
        const account = sql("SELECT * FROM users WHERE username=? AND active=1").get(username);
        if (!matches(password,account?.hash || dummyHash) || !account) {
          audit("login-failed",{username,ip:clientIp(req)});
          need(false,"login",401);
        }
        makeSession(res,account.id);
        return json(res,200,{ok:true});
      }
      if (route === "register" && post) {
        checkRate("register",clientIp(req),20);
        const rawCode = typeof body.inviteCode === "string" ? body.inviteCode.trim() : "";
        need(rawCode.length >= 8 && rawCode.length <= 128,"invalid-invite",422);
        const displayName = typeof body.name === "string" ? body.name.trim() : "";
        need(displayName && displayName.length <= 100,"invalid",422);
        const username = validUsername(body.username,422);
        const password = validPassword(body.password,422);
        const hash = passwordHash(password);
        const codeHash = encode(rawCode);
        const now = Date.now();
        const sessionToken = randomBytes(32).toString("hex");
        db.exec("BEGIN IMMEDIATE");
        try {
          const invite = sql("SELECT id,role,class_id,student_id,expires_at,used_at FROM invites WHERE code_hash=?").get(codeHash);
          need(invite && invite.used_at === null && invite.expires_at > now,"invalid-invite",422);
          if (invite.role === "student" && invite.class_id !== null) {
            need(sql("SELECT id FROM classes WHERE id=?").get(invite.class_id),"invalid-invite",422);
          }
          if (invite.role === "parent" && invite.student_id !== null) {
            need(sql(activeUser).get(invite.student_id)?.role === "student","invalid-invite",422);
          }
          need(!sql("SELECT id FROM users WHERE username=?").get(username),"username-taken",409);
          const claimed = sql("UPDATE invites SET used_at=? WHERE id=? AND used_at IS NULL AND expires_at>?").run(now,invite.id,now);
          need(claimed.changes === 1,"invalid-invite",422);
          const created = sql("INSERT INTO users(username,name,role,hash) VALUES(?,?,?,?)").run(username,displayName,invite.role,hash);
          const userId = Number(created.lastInsertRowid);
          sql("UPDATE invites SET used_by=? WHERE id=?").run(userId,invite.id);
          if (invite.role === "student" && invite.class_id !== null) {
            sql("INSERT OR IGNORE INTO enrollment(class_id,student_id) VALUES(?,?)").run(invite.class_id,userId);
          }
          if (invite.role === "parent" && invite.student_id !== null) {
            sql("INSERT OR IGNORE INTO family(parent_id,student_id) VALUES(?,?)").run(userId,invite.student_id);
          }
          sql("DELETE FROM sessions WHERE expires<?").run(now);
          sql("INSERT INTO sessions VALUES(?,?,?)").run(encode(sessionToken),userId,now + day / 2);
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
        res.setHeader("Set-Cookie",cookie(sessionToken));
        audit("register",{username,ip:clientIp(req)});
        return json(res,201,{ok:true});
      }
      const user = currentUser(req);
      need(user,"session",401);
      if (route === "invites" && get) {
        need(user.role === "admin" || user.role === "teacher","forbidden",403);
        const query = `
          SELECT i.id, i.role, i.class_id AS classId, c.name AS className,
                 i.student_id AS studentId, s.name AS studentName,
                 i.created_at AS createdAt, i.expires_at AS expiresAt, i.used_at AS usedAt
          FROM invites i
          LEFT JOIN classes c ON c.id=i.class_id
          LEFT JOIN users s ON s.id=i.student_id`;
        const rows = user.role === "admin"
          ? sql(query + " ORDER BY i.id DESC LIMIT 100").all()
          : sql(query + " WHERE i.created_by=? ORDER BY i.id DESC LIMIT 100").all(user.id);
        const now = Date.now();
        return json(res,200,{invites:rows.map(r => ({...r,status:r.usedAt ? "used" : r.expiresAt <= now ? "expired" : "active"}))});
      }
      if (route === "create-invite" && post) {
        need(user.role === "admin" || user.role === "teacher","forbidden",403);
        const inviteRole = body.role;
        need(["teacher","parent","student"].includes(inviteRole),"invalid",400);
        if (user.role === "teacher") need(inviteRole === "student" || inviteRole === "parent","forbidden",403);
        let classId = null, studentId = null;
        if (inviteRole === "student") {
          if (body.classId !== undefined && body.classId !== null && body.classId !== "") {
            need(Number.isSafeInteger(body.classId) && body.classId > 0);
            const cls = user.role === "admin"
              ? sql("SELECT id FROM classes WHERE id=?").get(body.classId)
              : sql("SELECT id FROM classes WHERE id=? AND teacher_id=?").get(body.classId,user.id);
            need(cls,"forbidden",403);
            classId = cls.id;
          } else if (user.role === "teacher") {
            need(false,"invalid",400);
          }
        } else if (inviteRole === "parent") {
          if (body.studentId !== undefined && body.studentId !== null && body.studentId !== "") {
            need(Number.isSafeInteger(body.studentId) && body.studentId > 0);
            const child = user.role === "admin"
              ? sql(activeUser).get(body.studentId)
              : sql("SELECT u.id,u.role FROM users u JOIN enrollment e ON e.student_id=u.id JOIN classes c ON c.id=e.class_id WHERE u.id=? AND u.active=1 AND c.teacher_id=?").get(body.studentId,user.id);
            need(child?.role === "student","forbidden",403);
            studentId = child.id;
          } else if (user.role === "teacher") {
            need(false,"invalid",400);
          }
        }
        const now = Date.now();
        let expiresAt = now + 7 * day;
        if (body.expiresInHours !== undefined) {
          need(Number.isInteger(body.expiresInHours) && body.expiresInHours >= 1 && body.expiresInHours <= 720,"invalid",400);
          expiresAt = now + body.expiresInHours * 3_600_000;
        } else if (body.expiresAt !== undefined) {
          need(Number.isSafeInteger(body.expiresAt) && body.expiresAt > now && body.expiresAt <= now + 30 * day,"invalid",400);
          expiresAt = body.expiresAt;
        }
        const inviteCode = randomBytes(18).toString("base64url");
        const inserted = sql("INSERT INTO invites(code_hash,role,class_id,student_id,created_by,created_at,expires_at) VALUES(?,?,?,?,?,?,?)")
          .run(encode(inviteCode),inviteRole,classId,studentId,user.id,now,expiresAt);
        audit("create-invite",{actorId:user.id,role:inviteRole,classId,studentId});
        return json(res,201,{id:Number(inserted.lastInsertRowid),inviteCode,role:inviteRole,classId,studentId,expiresAt});
      }
      if (route === "revoke-invite" && post) {
        need(user.role === "admin" || user.role === "teacher","forbidden",403);
        need(Number.isSafeInteger(body.id) && body.id > 0,"invalid",400);
        const now = Date.now();
        const resRevoke = user.role === "admin"
          ? sql("UPDATE invites SET expires_at=? WHERE id=? AND used_at IS NULL").run(now,body.id)
          : sql("UPDATE invites SET expires_at=? WHERE id=? AND created_by=? AND used_at IS NULL").run(now,body.id,user.id);
        need(resRevoke.changes === 1,"invalid-invite",404);
        audit("revoke-invite",{actorId:user.id,inviteId:body.id});
        return json(res,200,{ok:true});
      }
      if (route === "export-csv" && get) {
        need(user.role === "teacher" || user.role === "admin","forbidden",403);
        const classParam = url.searchParams.get("classId");
        const releaseParam = url.searchParams.get("release");
        const clauses = [];
        const params = [];
        if (user.role === "teacher") {
          const teacherClasses = sql("SELECT id FROM classes WHERE teacher_id=?").all(user.id).map(r => String(r.id));
          if (!teacherClasses.length) {
            res.writeHead(200,{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="madar-grades.csv"',"Cache-Control":"no-store"});
            return res.end("\uFEFFclass_id,release_id,lesson,learner,name,mode,idx,attempt,first_answer,answer,verdict,score,feedback\n");
          }
          if (classParam) {
            need(teacherClasses.includes(String(classParam)),"forbidden",403);
            clauses.push("r.class_id=?");
            params.push(String(classParam));
          } else {
            clauses.push("r.class_id IN (" + teacherClasses.map(() => "?").join(",") + ")");
            params.push(...teacherClasses);
          }
          clauses.push("r.owner=?");
          params.push(String(user.id));
        } else if (classParam) {
          clauses.push("r.class_id=?");
          params.push(String(classParam));
        }
        if (releaseParam) {
          const relNum = Number(releaseParam);
          need(Number.isSafeInteger(relNum) && relNum > 0,"invalid",400);
          clauses.push("a.release_id=?");
          params.push(relNum);
        }
        const whereSql = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
        const rows = sql("SELECT r.class_id,a.release_id,json_extract(r.content,'$.title') AS title,a.learner,a.name,a.mode,a.idx,a.attempt,a.first_answer,a.answer,COALESCE(v.verdict,a.verdict) AS verdict,COALESCE(v.score,CASE a.verdict WHEN 'correct' THEN 20 WHEN 'partial' THEN 10 WHEN 'incorrect' THEN 0 END) AS score,COALESCE(v.feedback,a.feedback) AS feedback FROM studio_progress a LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) JOIN studio_releases r ON a.release_id=r.sequence" + whereSql + " ORDER BY a.answered_at DESC").all(...params);
        const header = "class_id,release_id,lesson,learner,name,mode,idx,attempt,first_answer,answer,verdict,score,feedback";
        const lines = [header, ...rows.map(r => [r.class_id,r.release_id,r.title,r.learner,r.name,r.mode,r.idx,r.attempt,r.first_answer,r.answer,r.verdict,r.score,r.feedback].map(csvCell).join(","))];
        audit("export-csv",{actorId:user.id,role:user.role,rowCount:rows.length});
        res.writeHead(200,{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="madar-grades.csv"',"Cache-Control":"no-store"});
        return res.end("\uFEFF" + lines.join("\n") + "\n");
      }
      if (route === "audit" && get) {
        need(user.role === "admin","forbidden",403);
        const rawLimit = Number(url.searchParams.get("limit") || 100);
        const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(200,rawLimit) : 100;
        let entries = [];
        if (fs.existsSync(auditPath)) {
          const lines = fs.readFileSync(auditPath,"utf8").trim().split(/\r?\n/).filter(Boolean);
          entries = lines.slice(-limit).reverse().map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
        }
        return json(res,200,{entries});
      }
      if (route === "class-roster" && get) {
        need(user.role === "teacher" || user.role === "admin","forbidden",403);
        const cid = Number(url.searchParams.get("classId"));
        need(Number.isSafeInteger(cid) && cid > 0,"invalid",400);
        const cls = user.role === "admin"
          ? sql("SELECT c.id,c.name,c.teacher_id AS teacherId,u.name AS teacherName FROM classes c JOIN users u ON u.id=c.teacher_id WHERE c.id=?").get(cid)
          : sql("SELECT c.id,c.name,c.teacher_id AS teacherId,u.name AS teacherName FROM classes c JOIN users u ON u.id=c.teacher_id WHERE c.id=? AND c.teacher_id=?").get(cid,user.id);
        need(cls,"forbidden",403);
        const students = sql(`
          SELECT u.id, u.username, u.name, u.active,
                 (SELECT COUNT(*) FROM studio_progress p JOIN studio_releases r ON r.sequence=p.release_id WHERE p.learner=CAST(u.id AS TEXT) AND r.class_id=CAST(? AS TEXT)) AS totalAnswers,
                 (SELECT COUNT(*) FROM studio_progress p LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) JOIN studio_releases r ON r.sequence=p.release_id WHERE p.learner=CAST(u.id AS TEXT) AND r.class_id=CAST(? AS TEXT) AND COALESCE(v.verdict,p.verdict)='correct') AS correctAnswers
          FROM enrollment e JOIN users u ON u.id=e.student_id
          WHERE e.class_id=? ORDER BY u.name
        `).all(cid,cid,cid);
        const pendingInvites = sql("SELECT COUNT(*) AS count FROM invites WHERE class_id=? AND used_at IS NULL AND expires_at>?").get(cid,Date.now()).count;
        return json(res,200,{class:cls,students,pendingInvites});
      }
      if (route === "remove-student" && post) {
        need(user.role === "teacher" || user.role === "admin","forbidden",403);
        const cid = Number(body.classId), sid = Number(body.studentId);
        need(Number.isSafeInteger(cid) && cid > 0 && Number.isSafeInteger(sid) && sid > 0,"invalid",400);
        const cls = user.role === "admin"
          ? sql("SELECT id FROM classes WHERE id=?").get(cid)
          : sql("SELECT id FROM classes WHERE id=? AND teacher_id=?").get(cid,user.id);
        need(cls,"forbidden",403);
        const removed = sql("DELETE FROM enrollment WHERE class_id=? AND student_id=?").run(cid,sid);
        audit("remove-student",{actorId:user.id,classId:cid,studentId:sid,removed:removed.changes > 0});
        return json(res,200,{ok:true,removed:removed.changes > 0});
      }
      if (route === "bulk-invites" && post) {
        need(user.role === "teacher" || user.role === "admin","forbidden",403);
        const cid = Number(body.classId), count = Number(body.count);
        need(Number.isSafeInteger(cid) && cid > 0 && Number.isInteger(count) && count >= 1 && count <= 30,"invalid",400);
        const cls = user.role === "admin"
          ? sql("SELECT id FROM classes WHERE id=?").get(cid)
          : sql("SELECT id FROM classes WHERE id=? AND teacher_id=?").get(cid,user.id);
        need(cls,"forbidden",403);
        const now = Date.now();
        let expiresAt = now + 7 * day;
        if (body.expiresInHours !== undefined) {
          need(Number.isInteger(body.expiresInHours) && body.expiresInHours >= 1 && body.expiresInHours <= 720,"invalid",400);
          expiresAt = now + body.expiresInHours * 3_600_000;
        }
        const codes = [];
        db.exec("BEGIN IMMEDIATE");
        try {
          for (let i = 0; i < count; i++) {
            const inviteCode = randomBytes(18).toString("base64url");
            const ins = sql("INSERT INTO invites(code_hash,role,class_id,student_id,created_by,created_at,expires_at) VALUES(?,'student',?,NULL,?,?,?)")
              .run(encode(inviteCode),cid,user.id,now,expiresAt);
            codes.push({id:Number(ins.lastInsertRowid),inviteCode});
          }
          db.exec("COMMIT");
        } catch (error) { db.exec("ROLLBACK"); throw error; }
        audit("bulk-invites",{actorId:user.id,classId:cid,count});
        return json(res,201,{classId:cid,role:"student",count,expiresAt,invites:codes});
      }
      if (route === "agent-tools" && get) {
        const {listToolsForRole,toOpenAITools} = require("./agent-tools.cjs");
        const tools = url.searchParams.get("format") === "openai" ? toOpenAITools(user.role) : listToolsForRole(user.role);
        return json(res,200,{role:user.role,tools});
      }
      if (route === "agent-tools/confirm" && post) {
        checkRate("tools",String(user.id),120);
        const {confirmToolAction} = require("./agent-tools.cjs");
        const out = await confirmToolAction(studioDB,studioActorFor(user),body.confirmToken,generateLesson);
        audit("confirm-tool",{actorId:user.id,tool:out.tool});
        return json(res,200,out);
      }
      if (route === "telemetry" && get) {
        need(user.role === "admin" || user.role === "teacher","forbidden",403);
        const {getToolTelemetry} = require("./agent-tools.cjs");
        const rawLimit = Number(url.searchParams.get("limit") || 200);
        return json(res,200,await getToolTelemetry(studioDB,{limit:rawLimit}));
      }
      if (route === "agent-tools" && post) {
        checkRate("tools",String(user.id),120);
        const {dispatchTool} = require("./agent-tools.cjs");
        const out = await dispatchTool(studioDB,studioActorFor(user),body.tool,body.args,generateLesson);
        if (body.tool === "escalate_to_human" && out?.category === "child-safety") {
          audit("child-safety-escalation",{escalationId:out.escalationId,classId:out.classId});
          void sendSafetyAlert({escalationId:out.escalationId,classId:out.classId,category:out.category,timestamp:out.createdAt});
        }
        return json(res,200,out);
      }
      if (route==="studio" && post) {
        checkRate("studio",String(user.id),120);
        const actor = studioActorFor(user);
        if (body.action === "list-tools") {
          const {listToolsForRole} = require("./agent-tools.cjs");
          return json(res,200,{role:actor.role,tools:listToolsForRole(actor.role)});
        }
        if (body.action === "call-tool") {
          const {dispatchTool} = require("./agent-tools.cjs");
          return json(res,200,await dispatchTool(studioDB,actor,body.tool,body.args,generateLesson));
        }
        return json(res,200,await require("./lesson-studio.cjs").studio(studioDB,actor,body,generateLesson));
      }
      const fields=intakeFields[user.role];
      if (route === "reference" && (get || post)) {
        need(user.role === "student","forbidden",403);
        if(post && body.tool==="coach"){
          const current=reference.get(user.id);
          const previous=reference.retry(user.id,body);
          if(previous)return json(res,200,previous);
          need(current.revision===body.revision && current.tools.includes("hint"),"tool-unavailable",409);
          // A retry can arrive before the first provider response has returned.
          const key=user.id+":"+body.id;
          let entry=pendingGuidance.get(key);
          const signature=JSON.stringify([body.revision,body.tool,body.value]);
          if(entry)need(entry.signature===signature,"session-changed",409);
          else{
            const promise=chooseReferenceTool(current).then(choice=>reference.turn(user.id,body,choice)).finally(()=>pendingGuidance.delete(key));
            entry={signature,promise};pendingGuidance.set(key,entry);
          }
          return json(res,200,await entry.promise);
        }
        return json(res,200,get ? reference.get(user.id) : reference.turn(user.id,body));
      }
      if (route === "dashboard" && get) {
        const row=sql("SELECT answers,revision FROM intake_profiles WHERE user_id=?").get(user.id);
        return json(res,200,{...dashboard(user),reference:reference.reports(user),intake:{fields,answers:row?JSON.parse(row.answers):[],revision:row?.revision || 0,online:isOnline()}});
      }
      if (route === "intake-turn" && post) {
        need(Number.isInteger(body.step) && body.step>=0 && body.step<fields.length);
        return json(res,200,await intakeReply(user.role,fields[body.step],label(body.text,200)));
      }
      if (route === "intake-save" && post) {
        need(Number.isSafeInteger(body.revision) && body.revision>=0 && Array.isArray(body.answers) && body.answers.length===fields.length);
        const answers=JSON.stringify(body.answers.map(v=>label(v,200)));
        const result=body.revision===0
          ? sql("INSERT OR IGNORE INTO intake_profiles VALUES(?,?,1)").run(user.id,answers)
          : sql("UPDATE intake_profiles SET answers=?,revision=revision+1 WHERE user_id=? AND revision=?").run(answers,user.id,body.revision);
        need(result.changes,"profile-changed",409);
        return json(res,200,{ok:true});
      }
      if (route === "logout" && post) {
        const currentToken = getToken(req);
        if (currentToken) sql("DELETE FROM sessions WHERE token=?").run(encode(currentToken));
        res.setHeader("Set-Cookie",cookie(""));
        return json(res,200,{ok:true});
      }
      if (route === "password" && post) {
        const current = sql("SELECT hash FROM users WHERE id=?").get(user.id);
        need(matches(validPassword(body.old),current.hash),"login",401);
        sql("UPDATE users SET hash=? WHERE id=?").run(passwordHash(validPassword(body.password)),user.id);
        sql("DELETE FROM sessions WHERE user_id=?").run(user.id);
        if (user.username === "admin") fs.rmSync(path.join(stateDir,"admin-first-login.txt"),{force:true});
        makeSession(res,user.id);
        return json(res,200,{ok:true});
      }
      if (route === "agent" && (get || post)) {
        need(user.role === "admin","forbidden",403);
        return json(res,200,await checkModel(post,body?.key));
      }
      if (route === "question" && get) {
        need(user.role === "student","forbidden",403);
        const id = Number(url.searchParams.get("id"));
        const task = sql("SELECT t.skill,t.title,d.submitted,d.correct FROM tasks t JOIN deliveries d ON d.task_id=t.id WHERE t.id=? AND d.student_id=?").get(id,user.id);
        need(task,"forbidden",403);
        const {prompt,bar,expression,choices,explain} = tutor.classwork(task.skill,id+user.id);
        return json(res,200,{title:task.title,prompt,bar,expression,choices,
          ...(task.submitted ? {correct:!!task.correct,explanation:explain} : {})});
      }
      const execute = Object.hasOwn(commands[user.role] || {},route) && commands[user.role][route];
      need(post && execute,"forbidden",403);
      execute(body,user);
      return json(res,200,{ok:true});
    } catch (error) {
      return json(res,error.status || 400,{error:error.status ? error.message : "invalid",...(error.details || {})});
    }
  }
  school.inIndependentReference=req=>{
    const user=currentUser(req);
    return user?.role==="student" && ["transfer","retention"].includes(reference.get(user.id).stage);
  };
  school.actorRole = req => currentUser(req)?.role || null;
  school.runStudioTool = async (req,toolName,args) => {
    const user = currentUser(req);
    if (!user) return null;
    const {dispatchTool} = require("./agent-tools.cjs");
    const out = await dispatchTool(studioDB,studioActorFor(user),toolName,args,generateLesson);
    if (toolName === "escalate_to_human" && out?.category === "child-safety") {
      audit("child-safety-escalation",{escalationId:out.escalationId,classId:out.classId});
      void sendSafetyAlert({escalationId:out.escalationId,classId:out.classId,category:out.category,timestamp:out.createdAt});
    }
    return out;
  };
  school.learnerMemory = async req => {
    const user = currentUser(req);
    if (!user || user.role !== "student") return "";
    const row = sql("SELECT answers FROM intake_profiles WHERE user_id=?").get(user.id);
    const answers = row ? (() => { try { return JSON.parse(row.answers); } catch { return []; } })() : [];
    const {buildLearnerMemoryPrompt} = require("./agent-tools.cjs");
    return buildLearnerMemoryPrompt(studioDB,studioActorFor(user),answers);
  };
  school.health = () => {
    try { return sql("SELECT 1 AS ok").get()?.ok === 1; } catch { return false; }
  };
  return school;
}
module.exports = {createSchool};
