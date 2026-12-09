"use strict";
const lesson=require("./dist/reference-engine.js");
function referenceStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS reference_sessions(
    student INTEGER PRIMARY KEY REFERENCES users(id), state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reference_requests(
    student INTEGER REFERENCES users(id), id TEXT, payload TEXT NOT NULL, PRIMARY KEY(student,id));`);
  const read=id=>{const row=db.prepare("SELECT state FROM reference_sessions WHERE student=?").get(id);return row?JSON.parse(row.state):lesson.initial();};
  function turn(id,body,choice) {
    if(typeof body.id!=="string" || !/^[a-zA-Z0-9-]{8,70}$/.test(body.id) || !Number.isSafeInteger(body.revision))
      throw Object.assign(Error("invalid-request"),{status:400});
    const payload=JSON.stringify([body.revision,body.tool,body.value]);
    db.exec("BEGIN IMMEDIATE");
    try {
      let state=read(id);
      const old=db.prepare("SELECT payload FROM reference_requests WHERE student=? AND id=?").get(id,body.id);
      if(old ? old.payload!==payload : body.revision!==state.revision) throw Object.assign(Error("session-changed"),{status:409});
      if(!old) {
        state=lesson.act(state,choice || {tool:body.tool,value:body.value});
        db.prepare("INSERT INTO reference_sessions VALUES(?,?) ON CONFLICT(student) DO UPDATE SET state=excluded.state").run(id,JSON.stringify(state));
        db.prepare("INSERT INTO reference_requests VALUES(?,?,?)").run(id,body.id,payload);
      }
      db.exec("COMMIT");
      return lesson.view(state);
    } catch(e) {db.exec("ROLLBACK");throw e;}
  }
  function reports(user) {
    const scope={student:"s.student=?",parent:"EXISTS(SELECT 1 FROM family WHERE student_id=s.student AND parent_id=?)",teacher:"EXISTS(SELECT 1 FROM enrollment e JOIN classes c ON c.id=e.class_id WHERE e.student_id=s.student AND c.teacher_id=?)"}[user.role];
    if(!scope)return [];
    return db.prepare("SELECT u.name,s.state FROM reference_sessions s JOIN users u ON u.id=s.student WHERE u.active=1 AND "+scope+" ORDER BY u.name").all(user.id).map(r=>({name:r.name,...lesson.view(JSON.parse(r.state))}));
  }
  function retry(id,body){
    if(typeof body.id!=="string" || !/^[a-zA-Z0-9-]{8,70}$/.test(body.id))throw Object.assign(Error("invalid-request"),{status:400});
    const row=db.prepare("SELECT payload FROM reference_requests WHERE student=? AND id=?").get(id,body.id);
    if(!row)return null;
    if(row.payload!==JSON.stringify([body.revision,body.tool,body.value]))throw Object.assign(Error("session-changed"),{status:409});
    return lesson.view(read(id));
  }
  return {get:id=>lesson.view(read(id)),turn,retry,reports};
}
module.exports={referenceStore};
