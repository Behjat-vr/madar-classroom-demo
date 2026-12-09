"use strict";
const {DatabaseSync} = require("node:sqlite");
const {randomBytes, scryptSync, timingSafeEqual, createHash} = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const tutor = require("./dist/tutor-engine.js");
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
function validPassword(value) {
  need(typeof value === "string" && value.length >= 12 && value.length <= 128,"password-length");
  return value;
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
  const cookie = token => "madar_session="+token+"; Path=/; HttpOnly; SameSite=Strict; Max-Age="+(token ? 43200 : 0);
  const getToken = req => /(?:^|;\s*)madar_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || "")?.[1];
  const makeSession = (res,id) => {
    const token = randomBytes(32).toString("hex");
    sql("DELETE FROM sessions WHERE expires<?").run(Date.now());
    sql("INSERT INTO sessions VALUES(?,?,?)").run(encode(token),id,Date.now()+day/2);
    res.setHeader("Set-Cookie",cookie(token));
  };
  const attempts = [];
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
        const now = Date.now();
        while (attempts.length && attempts[0]<now-60_000) attempts.shift();
        need(attempts.length<20,"rate",429);
        attempts.push(now);
        const username = label(body.username,40).toLowerCase();
        const password = validPassword(body.password);
        const account = sql("SELECT * FROM users WHERE username=? AND active=1").get(username);
        need(matches(password,account?.hash || dummyHash) && account,"login",401);
        makeSession(res,account.id);
        return json(res,200,{ok:true});
      }
      const user = currentUser(req);
      need(user,"session",401);
      if (route === "agent-tools" && get) {
        const {listToolsForRole} = require("./agent-tools.cjs");
        return json(res,200,{role:user.role,tools:listToolsForRole(user.role)});
      }
      if (route === "agent-tools" && post) {
        const {dispatchTool} = require("./agent-tools.cjs");
        return json(res,200,await dispatchTool(studioDB,studioActorFor(user),body.tool,body.args,generateLesson));
      }
      if (route==="studio" && post) {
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
        sql("DELETE FROM sessions WHERE token=?").run(encode(token));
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
    return dispatchTool(studioDB,studioActorFor(user),toolName,args,generateLesson);
  };
  return school;
}
module.exports = {createSchool};
