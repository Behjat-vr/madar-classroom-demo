import schema from "../studio-schema.cjs";
import studioKit from "../lesson-studio.cjs";
import agentTools from "../agent-tools.cjs";
import conversationKit from "../conversation.cjs";
const {studio,aiMessages,decodeProposal,requireValue,field}=studioKit;
const {listToolsForRole,toOpenAITools,dispatchTool,confirmToolAction,getToolTelemetry}=agentTools;
const {parseStudioToolIntent,formatToolConversationReply}=conversationKit;

async function digest(key) {
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
const uuid=/^[a-f0-9-]{36}$/;
export function hostedStudio(request,env,b,json) {
  if (!b || typeof b!=="object") return json({error:"invalid"},400);
  const token=request.headers.get("Authorization")?.replace(/^Bearer /,"") || "";
  const workspace=b.action==="create-workspace" ? crypto.randomUUID() : String(b.invite || token).split(".")[0];
  if (!uuid.test(workspace)) return json({error:"session"},401);
  const stub=env.STUDIO.get(env.STUDIO.idFromName(workspace));
  return stub.fetch("https://studio.internal/",{method:"POST",body:JSON.stringify({b,token,workspace,ip:request.headers.get("CF-Connecting-IP")})}).then(async r=>json(await r.json(),r.status));
}
export class LessonStudio {
  constructor(ctx,env) {
    this.env=env;
    const sql=ctx.storage.sql;
    sql.exec(schema.content);sql.exec(schema.rooms);
    this.db={transaction:fn=>ctx.storage.transactionSync(fn),all:(q,v)=>sql.exec(q,...v).toArray(),run:(q,v)=>sql.exec(q,...v).rowsWritten};
  }
  async fetch(request) {
    const {b,token,workspace,ip}=await request.json();
    const env=this.env,db=this.db;
    const json=(data,status=200)=>Response.json(data,{status});
    try {
      async function limited() {
        const rate=await env.CHAT_LIMIT.limit({key:"studio:"+ip});
        requireValue(rate.success,"rate",429);
      }
      const owner=await digest(token);
      async function room(hash,name) {
        const roomId=workspace+"."+crypto.randomUUID();
        await db.run("INSERT INTO studio_rooms(id,teacher_hash,name) VALUES(?,?,?)",[roomId,hash,field(name,90)]);
        return roomId;
      }
      if(b.action==="create-workspace") {
        await limited();
        const secret=workspace+"."+crypto.randomUUID()+crypto.randomUUID();
        await room(await digest(secret),b.name);
        return json({secret});
      }
      const classes=token ? await db.all("SELECT id,name FROM studio_rooms WHERE teacher_hash=? ORDER BY rowid",[owner]) : [];
      let actor={role:"teacher",owner,classes};
      const [member]=token && !classes.length ? await db.all("SELECT * FROM studio_members WHERE student_hash=? OR parent_hash=?",[owner,owner]):[];
      if(member){
        actor={role:member.student_hash===owner?"student":"parent",owner:member.learner,name:member.name,children:[member.learner],classes:await db.all("SELECT id,name FROM studio_rooms WHERE id=?",[member.room])};
      }else if (!classes.length) {
        requireValue(typeof b.invite==="string" && b.invite.length===73,"session",401);
        const rooms=await db.all("SELECT id,name FROM studio_rooms WHERE id=?",[b.invite]);
        requireValue(rooms.length,"session",401);
        actor={role:"student",classes:rooms};
      }
      if(b.action==="add-member"){
        requireValue(actor.role==="teacher" && classes.some(c=>c.id===b.classId),"forbidden",403);
        await limited();
        const [{count}]=await db.all("SELECT COUNT(*) AS count FROM studio_members",[]);
        requireValue(Number(count)<200,"member-limit",409);
        const student=workspace+"."+crypto.randomUUID(),parent=workspace+"."+crypto.randomUUID();
        await db.run("INSERT INTO studio_members VALUES(?,?,?,?,?)",[crypto.randomUUID(),field(b.name,90),b.classId,await digest(student),await digest(parent)]);
        return json({student,parent});
      }
      if(b.action==="add-class") {
        requireValue(actor.role==="teacher","forbidden",403); await limited();
        requireValue(classes.length<40);
        return json({id:await room(owner,b.name)});
      }
      const callAI = async (kind,instruction,current) => {
        await limited();
        let reply;
        try{reply=await env.AI.run("@cf/qwen/qwen3.8-27b",{messages:aiMessages(kind,instruction,current),max_tokens:1500,temperature:0.35,chat_template_kwargs:{enable_thinking:false}});}
        catch{throw Object.assign(Error("generation-failed"),{status:503});}
        return decodeProposal(reply.choices?.[0]?.message?.content ?? reply.response);
      };
      if (b.action === "list-tools") return json({role:actor.role,tools:b.format === "openai" ? toOpenAITools(actor.role) : listToolsForRole(actor.role)});
      if (b.action === "call-tool") return json(await dispatchTool(db,actor,b.tool,b.args,callAI));
      if (b.action === "confirm-tool") return json(await confirmToolAction(db,actor,b.confirmToken,callAI));
      if (b.action === "telemetry") {
        requireValue(actor.role === "teacher","forbidden",403);
        return json(await getToolTelemetry(db,{limit:b.limit}));
      }
      if (b.action === "conversation-tool") {
        const cmd = parseStudioToolIntent(b.text,actor.role,b.studioContext);
        if (!cmd) return json({matched:false});
        try {
          const data = await dispatchTool(db,actor,cmd.tool,cmd.args,callAI);
          return json({matched:true,source:"agent-tool",reply:{text:formatToolConversationReply(cmd.tool,data)},toolResult:{tool:cmd.tool,ok:true,data}});
        } catch (err) {
          return json({
            matched:true,
            source:"agent-tool",
            reply:{text:err.details?.message || "برای اجرای این درخواست، زمینهٔ کلاس یا درس را دقیق‌تر مشخص کنید."},
            toolResult:{tool:cmd.tool,ok:false,status:err.status || 400,error:err.message,...(err.details || {})}
          });
        }
      }
      const result=await studio(db,actor,b,callAI);
      return json(result);
    } catch(e) {return json({error:e.status ? e.message : "studio-unavailable",...(e.details || {})},e.status || 503);}
  }
}
