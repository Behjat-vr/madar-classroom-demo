"use strict";
const {studio,requireValue,field} = require("./lesson-studio.cjs");

const piiPattern = /(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|[0-9۰-۹٠-٩](?:[\s().+-]*[0-9۰-۹٠-٩]){7})/iu;

function norm(s) {
  return String(s || "").normalize("NFKC").trim().toLowerCase()
    .replace(/ي/g,"ی").replace(/ك/g,"ک")
    .replace(/[۰-۹٠-٩]/g,c => String(c.charCodeAt(0) % 16))
    .replace(/\u200C/g," ")
    .replace(/\s+/g," ");
}

function leaksReferenceAnswer(replyText, referenceAnswer) {
  const cleanReply = norm(replyText);
  const cleanRef = norm(referenceAnswer);
  if (!cleanReply || !cleanRef) return false;
  if (/^\d{1,6}$/.test(cleanRef)) {
    const direct = new RegExp("(?:جواب|پاسخ|نتیجه|حاصل|برابر).{0,24}(?:^|[\\s:،=])" + cleanRef + "(?=$|[\\s.!،؟])","u");
    return direct.test(cleanReply);
  }
  return cleanRef.length >= 2 && cleanReply.includes(cleanRef);
}

function guardTutorOutput(text, referenceAnswers, fallbackText) {
  if (typeof text !== "string" || !text.trim()) return {text:fallbackText,guarded:"empty"};
  if (piiPattern.test(text)) return {text:fallbackText,guarded:"pii"};
  const refs = Array.isArray(referenceAnswers) ? referenceAnswers : [referenceAnswers];
  for (const ref of refs) {
    if (ref && leaksReferenceAnswer(text,ref)) {
      return {text:fallbackText,guarded:"answer-disclosure"};
    }
  }
  return {text:text.trim(),guarded:null};
}

const toolDefinitions = [
  {
    name:"get_approved_lesson_context",
    allowedRoles:["teacher","student"],
    mutates:"read-only",
    description:"خواندن نسخهٔ منتشرشدهٔ درس و جایگاه سؤال‌ها (بدون افشای پاسخ مرجع برای دانش‌آموز).",
    inputSchema:{release:"integer (optional if packId given)",packId:"string (optional)"},
    errors:["400 invalid","403 forbidden","404 release-not-found"]
  },
  {
    name:"teach_approved_lesson",
    allowedRoles:["student"],
    mutates:"read-only",
    description:"ارائهٔ توضیح متناسب با سطح و پرسش دانش‌آموز بر پایهٔ متن تأییدشدهٔ درس (با محافظ عدم افشای پاسخ و بازگشت به متن درس در صورت قطع مدل).",
    inputSchema:{release:"integer (optional if packId given)",packId:"string (optional)",studentQuestion:"string (optional, <=400)"},
    errors:["400 invalid","403 forbidden","422 personal-info"]
  },
  {
    name:"prepare_lesson_pack",
    allowedRoles:["teacher"],
    mutates:"Inserts or reuses an idempotent draft row in studio_packs.",
    description:"ساخت پیش‌نویس تمرین و تکلیف از سؤال‌های تأییدشدهٔ نسخهٔ منتشرشده با رعایت جایگاه و گزارش دقیق کمبود.",
    inputSchema:{instruction:"string (optional)",practiceCount:"integer (optional)",homeworkCount:"integer (optional)",classId:"string (optional)",lesson:"string (optional)",release:"integer (optional)",title:"string (optional)"},
    errors:["400 pack-counts-unclear","403 forbidden","404 no-class|no-published-lesson|lesson-not-published|release-not-found","409 ambiguous-class|ambiguous-lesson|class-release-mismatch","422 insufficient-questions"]
  },
  {
    name:"publish_lesson_pack",
    allowedRoles:["teacher"],
    mutates:"Publishes a draft studio_packs row for the class (idempotent).",
    description:"انتشار بستهٔ تمرین و تکلیف برای کلاس پس از تأیید صریح معلم.",
    inputSchema:{packId:"string",approved:"boolean (must be true)",signature:"string"},
    errors:["400 invalid","403 forbidden","404 pack-not-found","409 approval-required|changed"]
  },
  {
    name:"draft_lesson_questions",
    allowedRoles:["teacher"],
    mutates:"read-only (returns editable draft proposals; requires explicit teacher save).",
    description:"ساخت پیش‌نویس سؤال و پاسخ مرجع برای درس جهت بازبینی معلم.",
    inputSchema:{instruction:"string",lesson:"object {title,goal,body,questions?,modes?}"},
    errors:["400 question-count|invalid","403 forbidden","502 generation-failed","503 generation-failed"]
  },
  {
    name:"revise_question_draft",
    allowedRoles:["teacher"],
    mutates:"read-only (returns revised proposal; does not overwrite bank before teacher save).",
    description:"بازنویسی پیش‌نویس یک سؤال و پاسخ مرجع آن طبق دستور معلم.",
    inputSchema:{instruction:"string",lesson:"object {title,goal,body}",question:"object {prompt,answer}"},
    errors:["400 invalid","403 forbidden","502 generation-failed","503 generation-failed"]
  },
  {
    name:"submit_student_answer",
    allowedRoles:["student"],
    mutates:"Writes studio_answers (attempt 1) or studio_retries (attempt > 1); preserves first_answer and current answer.",
    description:"ثبت پاسخ یا تلاش دوبارهٔ دانش‌آموز، ارزیابی معادل‌های فارسی، راهنمایی بدون لو دادن جواب و ثبت در صف معلم در صورت ابهام.",
    inputSchema:{release:"integer (optional if packId given)",packId:"string (optional)",mode:"'practice'|'homework'",idx:"integer",answer:"string",afterAttempt:"integer (optional for retry)"},
    errors:["400 invalid","403 forbidden","409 changed","422 personal-info"]
  },
  {
    name:"record_teacher_review",
    allowedRoles:["teacher"],
    mutates:"Inserts or updates studio_reviews (0..20 final score & feedback) with optimistic revision lock.",
    description:"ثبت نظر نهایی و نمرهٔ معلم روی پاسخ دانش‌آموز.",
    inputSchema:{release:"integer",learner:"string",mode:"'practice'|'homework'",idx:"integer",verdict:"'correct'|'partial'|'incorrect'",score:"integer 0..20 (optional)",feedback:"string",revision:"integer (default 0)",attempt:"integer (default 1)"},
    errors:["400 invalid","403 forbidden","409 changed"]
  },
  {
    name:"get_progress_report",
    allowedRoles:["teacher","parent","student"],
    mutates:"read-only",
    description:"گزارش پیشرفت تحصیلی با رعایت دقیق دامنهٔ نقش (معلم: کلاس خود، والد: فرزند متصل، دانش‌آموز: فقط نتایج خود).",
    inputSchema:{},
    errors:["403 forbidden"]
  },
  {
    name:"escalate_to_human",
    allowedRoles:["student","teacher","parent"],
    mutates:"Inserts or deduplicates a minimized row in studio_escalations (no private chat text stored).",
    description:"ثبت ارجاع به معلم یا مسئول انسانی هنگام گیرکردن آموزشی یا نگرانی حفاظت کودک (بدون ذخیرهٔ متن خصوصی).",
    inputSchema:{category:"'stuck-learning'|'child-safety'|'teacher-review-request'",classId:"string (optional)",release:"integer (optional)",learner:"string (teacher/parent only)"},
    errors:["400 invalid","403 forbidden","404 no-class"]
  },
  {
    name:"scaffold_student_step",
    allowedRoles:["student"],
    mutates:"Records the requested scaffolding rung (1..3) in studio_scaffolds without leaking the reference answer.",
    description:"ارائهٔ نردبان راهنمایی ۳ پله‌ای (۱: پرسش هدایت‌گر، ۲: مثال عینی مشابه، ۳: شکستن قدم اول + دعوت به کمک بزرگ‌تر) متناسب با سؤال جاری.",
    inputSchema:{release:"integer (optional if packId given)",packId:"string (optional)",mode:"'practice'|'homework'",idx:"integer",rung:"integer 1..3 (optional; auto-advances)"},
    errors:["400 invalid","403 forbidden","404 release-not-found","409 already-closed"]
  },
  {
    name:"diagnose_class_misconceptions",
    allowedRoles:["teacher"],
    mutates:"read-only",
    description:"تحلیل تکوینی کلاس: شناسایی دشوارترین سؤال‌ها، میانگین تلاش‌ها، تعداد درخواست سرنخ، دانش‌آموزان نیازمند توجه و پیشنهاد بازآموزی.",
    inputSchema:{classId:"string (optional if teacher has 1 class)",release:"integer (optional)"},
    errors:["403 forbidden","404 no-class"]
  },
  {
    name:"plan_spaced_review",
    allowedRoles:["student","teacher"],
    mutates:"read-only",
    description:"برنامه‌ریزی مرور فاصله‌دار و بازگشت پس از غیبت (حداکثر ۳ سؤال اولویت‌دار بر اساس خطا، کمک‌خواهی و زمان گذشته؛ بدون پاسخ مرجع برای دانش‌آموز).",
    inputSchema:{learner:"string (teacher only)",classId:"string (optional)",now:"integer timestamp (optional)"},
    errors:["403 forbidden","404 no-class"]
  },
  {
    name:"record_pedagogical_praise",
    allowedRoles:["teacher"],
    mutates:"Inserts a trait-based pedagogical praise note in studio_pedagogy_notes.",
    description:"ثبت تشویق تربیتی مستند به تلاش، پشتکار، کنجکاوی، دقت یا کمک‌خواهی به‌موقع (فراتر از نمره) برای دانش‌آموز و والد.",
    inputSchema:{classId:"string",learner:"string",trait:"'persistence'|'curiosity'|'accuracy'|'help-seeking'|'growth'",message:"string (<=350)",visibleToParent:"boolean (default true)"},
    errors:["400 invalid","403 forbidden","422 personal-info"]
  },
  {
    name:"set_learning_habit_or_break",
    allowedRoles:["student","teacher"],
    mutates:"Records a non-punitive study habit or calming break check-in in studio_pedagogy_notes.",
    description:"مدیریت خستگی، اضطراب یادگیری، استراحت کوتاه یا عادت مطالعهٔ روزانه بدون اثر منفی بر نمره.",
    inputSchema:{mood:"'calm'|'tired'|'frustrated'|'curious' (student)",habit:"string (optional, <=240)",classId:"string (optional)",learner:"string (teacher only)"},
    errors:["400 invalid","403 forbidden","404 no-class","422 personal-info"]
  },
  {
    name:"share_family_guidance",
    allowedRoles:["teacher"],
    mutates:"Inserts a family-only home activity tip in studio_pedagogy_notes (hidden from student, visible only to linked parent and teacher).",
    description:"ارسال راهنمای کوتاه و عملی تربیتی-آموزشی برای همراهی والدین در خانه (مثلاً فعالیت ۵ دقیقه‌ای بدون سرزنش).",
    inputSchema:{classId:"string",learner:"string",topic:"string (<=120)",activity:"string (<=350)"},
    errors:["400 invalid","403 forbidden","422 personal-info"]
  },
  {
    name:"get_pedagogical_journal",
    allowedRoles:["teacher","parent","student"],
    mutates:"read-only",
    description:"مشاهدهٔ دفترچهٔ تربیتی و یادداشت‌های رشد با رعایت دقیق حریم هر نقش (دانش‌آموز: تشویق و عادت خود؛ والد: فرزند متصل + راهنمای خانه؛ معلم: کلاس خود + ارجاع‌های باز).",
    inputSchema:{classId:"string (optional, teacher only)"},
    errors:["403 forbidden"]
  },
  {
    name:"resolve_escalation",
    allowedRoles:["teacher"],
    mutates:"Marks an open studio_escalations record as resolved with resolved_at timestamp and optional teacher resolution note.",
    description:"بستن و ثبت نتیجهٔ رسیدگی به یک ارجاع انسانی باز در کلاس‌های معلم.",
    inputSchema:{escalationId:"string",resolutionNote:"string (optional, <=350)"},
    errors:["400 invalid","403 forbidden","404 missing","409 already-resolved","422 personal-info"]
  },
  {
    name:"get_teacher_action_queue",
    allowedRoles:["teacher"],
    mutates:"read-only",
    description:"دریافت کارتابل اولویت‌بندی‌شدهٔ روزانهٔ معلم: ارجاع‌های باز (ایمنی کودک در اولویت اول)، پاسخ‌های در انتظار بررسی (قدیمی‌ترین اول) و بسته‌های پیش‌نویس منتشرنشده.",
    inputSchema:{classId:"string (optional)"},
    errors:["403 forbidden"]
  },
  {
    name:"get_student_mastery_profile",
    allowedRoles:["teacher","parent","student"],
    mutates:"read-only",
    description:"گزارش تسلط درس‌به‌درس دانش‌آموز (تسلط، در حال رشد، نیازمند همراهی)، نرخ بهبود در تلاش دوباره و میزان استفاده از داربست، با رعایت دقیق دامنهٔ هر نقش.",
    inputSchema:{learner:"string (required for teacher, optional for parent with one child)"},
    errors:["400 invalid","403 forbidden"]
  }
];

const sensitiveTools = new Set(["publish_lesson_pack","record_teacher_review","resolve_escalation","share_family_guidance"]);

function parseFieldSpec(rawSpec) {
  if (typeof rawSpec !== "string") {
    return {schema:{type:"object"},optional:false};
  }
  const optional = /\boptional\b/i.test(rawSpec);
  const enumParts = rawSpec.split("|").map(s => s.trim()).filter(Boolean);
  if (enumParts.length >= 2 && enumParts.every(p => /^[a-z0-9_-]+$/i.test(p.replace(/\s*\(.*\)$/,"")))) {
    return {
      schema:{type:"string",enum:enumParts.map(p => p.replace(/\s*\(.*\)$/,""))},
      optional
    };
  }
  const lower = rawSpec.toLowerCase();
  if (lower.startsWith("boolean")) return {schema:{type:"boolean"},optional};
  if (lower.startsWith("number") || lower.startsWith("integer")) return {schema:{type:"integer"},optional};
  if (lower.startsWith("object")) return {schema:{type:"object"},optional};
  if (lower.startsWith("array")) return {schema:{type:"array"},optional};
  return {schema:{type:"string"},optional};
}

function toJsonSchema(def) {
  const properties = {};
  const required = [];
  for (const [key,rawSpec] of Object.entries(def.inputSchema || {})) {
    const {schema,optional} = parseFieldSpec(rawSpec);
    properties[key] = schema;
    if (!optional) required.push(key);
  }
  return {type:"object",properties,required,additionalProperties:false};
}

function toOpenAITools(role) {
  return listToolsForRole(role).map(def => ({
    type:"function",
    function:{
      name:def.name,
      description:def.description,
      parameters:toJsonSchema(def)
    }
  }));
}

function validateToolArgs(def,rawArgs) {
  requireValue(rawArgs === undefined || (rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)),"invalid",400);
  const args = rawArgs || {};
  const schema = toJsonSchema(def);
  for (const [key,val] of Object.entries(args)) {
    if (val === undefined || val === null) continue;
    const prop = schema.properties[key];
    if (!prop) continue;
    if (prop.type === "boolean") requireValue(typeof val === "boolean","invalid",400);
    else if (prop.type === "integer") requireValue(typeof val === "number" && Number.isInteger(val),"invalid",400);
    else if (prop.type === "string") {
      requireValue(typeof val === "string" || typeof val === "number","invalid",400);
      if (prop.enum) requireValue(prop.enum.includes(String(val)),"invalid",400);
    } else if (prop.type === "object") requireValue(typeof val === "object" && !Array.isArray(val),"invalid",400);
    else if (prop.type === "array") requireValue(Array.isArray(val),"invalid",400);
  }
  return args;
}

function listToolsForRole(role) {
  return toolDefinitions
    .filter(t => t.allowedRoles.includes(role))
    .map(t => ({...t,requiresConfirmation:sensitiveTools.has(t.name)}));
}

async function recordToolTrace(db,{tool,role,status,source,guarded,durationMs}) {
  try {
    const traceId = "tr-" + Date.now().toString(36) + "-" + Math.abs(Math.floor(Math.random() * 1e6)).toString(36);
    await db.run(
      "INSERT INTO studio_tool_traces(id,tool,role,status,source,guarded,duration_ms,created_at) VALUES(?,?,?,?,?,?,?,?)",
      [traceId,tool,role,status,source || "deterministic",guarded || null,Math.max(0,Math.round(durationMs)),Date.now()]
    );
  } catch { /* Telemetry must never break tool execution. */ }
}

async function getToolTelemetry(db,{limit = 200} = {}) {
  const safeLimit = Number.isInteger(limit) && limit >= 1 ? Math.min(500,limit) : 200;
  let rows = [];
  try {
    rows = await db.all(
      "SELECT tool,role,status,source,guarded,duration_ms AS durationMs,created_at AS createdAt FROM studio_tool_traces ORDER BY created_at DESC LIMIT ?",
      [safeLimit]
    );
  } catch {
    return {totalCalls:0,errorCount:0,guardTriggerCount:0,byTool:[]};
  }
  const byTool = new Map();
  let errorCount = 0, guardTriggerCount = 0;
  for (const r of rows) {
    if (r.status !== "ok") errorCount++;
    if (r.guarded) guardTriggerCount++;
    if (!byTool.has(r.tool)) byTool.set(r.tool,{tool:r.tool,calls:0,errors:0,guardTriggers:0,totalMs:0});
    const st = byTool.get(r.tool);
    st.calls++;
    if (r.status !== "ok") st.errors++;
    if (r.guarded) st.guardTriggers++;
    st.totalMs += Number(r.durationMs) || 0;
  }
  return {
    totalCalls:rows.length,
    errorCount,
    guardTriggerCount,
    byTool:[...byTool.values()].map(t => ({
      tool:t.tool,calls:t.calls,errors:t.errors,guardTriggers:t.guardTriggers,
      avgDurationMs:t.calls ? Math.round(t.totalMs / t.calls) : 0
    }))
  };
}

async function proposeToolAction(db,actor,toolName,rawArgs) {
  const def = toolDefinitions.find(t => t.name === toolName);
  requireValue(def,"unknown-tool",404);
  requireValue(def.allowedRoles.includes(actor.role),"forbidden",403);
  requireValue(actor.owner,"forbidden",403);
  const args = validateToolArgs(def,rawArgs);
  const now = Date.now();
  const expiresAt = now + 10 * 60_000;
  const token = "cfm-" + (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : (now.toString(36) + "-" + Math.abs(Math.floor(Math.random() * 1e9)).toString(36)));
  const summary = "تأیید اجرای ابزار «" + def.name + "» (" + def.description.slice(0,90) + ")";
  await db.run(
    "INSERT INTO studio_pending_actions(token,owner,role,tool,args,summary,created_at,expires_at,confirmed_at) VALUES(?,?,?,?,?,?,?,?,NULL)",
    [token,String(actor.owner),actor.role,def.name,JSON.stringify(args),summary,now,expiresAt]
  );
  return {requiresConfirmation:true,confirmToken:token,tool:def.name,args,summary,expiresAt};
}

async function confirmToolAction(db,actor,confirmToken,generate) {
  const token = field(String(confirmToken || ""),80);
  requireValue(actor?.owner,"forbidden",403);
  const [pending] = await db.all("SELECT * FROM studio_pending_actions WHERE token=?",[token]);
  requireValue(pending,"missing",404);
  requireValue(pending.owner === String(actor.owner) && pending.role === actor.role,"forbidden",403);
  const now = Date.now();
  requireValue(pending.confirmed_at === null,"already-confirmed",409,{message:"این عملیات قبلاً تأیید و اجرا شده است."});
  requireValue(pending.expires_at > now,"expired",410,{message:"مهلت تأیید این پیشنهاد به پایان رسیده است."});
  const claimed = await db.run(
    "UPDATE studio_pending_actions SET confirmed_at=? WHERE token=? AND owner=? AND confirmed_at IS NULL AND expires_at>?",
    [now,token,String(actor.owner),now]
  );
  requireValue(claimed,"already-confirmed",409);
  const args = JSON.parse(pending.args);
  const result = await dispatchTool(db,actor,pending.tool,args,generate);
  return {confirmed:true,tool:pending.tool,result};
}

async function buildLearnerMemoryPrompt(db,actor,intakeAnswers = []) {
  if (!actor || actor.role !== "student" || !actor.owner) return "";
  try {
    const rooms = (actor.classes || []).map(c => String(c.id));
    if (!rooms.length) return "";
    const rows = await db.all(
      "SELECT a.release_id,a.attempt,a.first_verdict,COALESCE(v.verdict,a.verdict) AS verdict,COALESCE(v.score,CASE a.verdict WHEN 'correct' THEN 20 WHEN 'partial' THEN 10 WHEN 'incorrect' THEN 0 END) AS score,json_extract(r.content,'$.title') AS title FROM studio_progress a LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) JOIN studio_releases r ON a.release_id=r.sequence WHERE a.learner=? AND r.class_id IN (" + rooms.map(() => "?").join(",") + ") ORDER BY a.answered_at DESC LIMIT 20",
      [actor.owner,...rooms]
    );
    const [sc] = await db.all("SELECT COUNT(*) AS count FROM studio_scaffolds WHERE learner=?",[actor.owner]);
    const [moodRow] = await db.all("SELECT trait FROM studio_pedagogy_notes WHERE learner=? AND kind='habit-goal' ORDER BY created_at DESC LIMIT 1",[actor.owner]);
    const parts = [];
    if (rows.length) {
      const scored = rows.filter(r => typeof r.score === "number");
      const pct = scored.length ? Math.round((scored.reduce((a,b) => a + b.score,0) / (scored.length * 20)) * 100) : null;
      if (pct !== null) parts.push("تسلط اخیر: " + pct + "٪");
      const struggled = rows.find(r => ["incorrect","partial"].includes(r.verdict));
      if (struggled?.title) parts.push("نیازمند تمرین بیشتر در «" + struggled.title + "»");
    }
    if (Number(sc?.count || 0) > 0) parts.push("داربست استفاده‌شده: " + sc.count);
    const moodLabels = {tired:"خسته",frustrated:"کمی کلافه",curious:"کنجکاو",calm:"آرام"};
    if (moodRow?.trait && moodLabels[moodRow.trait]) parts.push("حال اخیر: " + moodLabels[moodRow.trait]);
    if (Array.isArray(intakeAnswers) && intakeAnswers.length) {
      const pref = String(intakeAnswers[1] || intakeAnswers[0] || "").trim().slice(0,60);
      if (pref && !piiPattern.test(pref)) parts.push("ترجیح یادگیری: " + pref);
    }
    if (!parts.length) return "";
    return "حافظهٔ آموزشی معتبر دانش‌آموز (فقط زمینه، بدون افشای پاسخ): " + parts.join(" · ").slice(0,260);
  } catch {
    return "";
  }
}

function summarizeReport(rows) {
  const scored = rows.filter(r => typeof r.score === "number");
  const averageScore = scored.length ? Number((scored.reduce((acc,r) => acc + r.score,0) / scored.length).toFixed(2)) : null;
  return {
    totalAnswers:rows.length,
    correctCount:rows.filter(r => r.verdict === "correct").length,
    needsReviewCount:rows.filter(r => r.verdict === "review").length,
    retriedCount:rows.filter(r => (r.attempt || 1) > 1).length,
    teacherReviewedCount:rows.filter(r => (r.revision || 0) > 0).length,
    averageScore
  };
}

async function resolveActorRelease(db,actor,args) {
  const rooms = (actor.classes || []).map(c => String(c.id));
  let packRow = null;
  let releaseSeq = args.release;
  if (args.packId !== undefined && args.packId !== null) {
    const pid = field(String(args.packId),64);
    const rows = actor.role === "teacher"
      ? await db.all("SELECT * FROM studio_packs WHERE id=? AND owner=?",[pid,actor.owner])
      : await db.all("SELECT * FROM studio_packs WHERE id=? AND status='published'",[pid]);
    packRow = rows[0];
    requireValue(packRow && rooms.includes(packRow.class_id),"forbidden",403);
    releaseSeq = packRow.release_id;
  }
  requireValue(Number.isSafeInteger(releaseSeq) && releaseSeq > 0,"invalid",400);
  const [r] = await db.all("SELECT * FROM studio_releases WHERE sequence=?",[releaseSeq]);
  requireValue(r,"release-not-found",404);
  requireValue(rooms.includes(r.class_id) && (actor.role !== "teacher" || r.owner === actor.owner),"forbidden",403);
  return {releaseRow:r,packRow};
}

async function dispatchTool(db,actor,toolName,rawArgs,generate) {
  const startedAt = Date.now();
  try {
    const def = toolDefinitions.find(t => t.name === toolName);
    requireValue(def,"unknown-tool",404,{message:"ابزار درخواستی در فهرست ابزارهای مجاز وجود ندارد."});
    requireValue(def.allowedRoles.includes(actor.role),"forbidden",403);
    const args = validateToolArgs(def,rawArgs);
    const result = await dispatchToolCore(db,actor,toolName,args,generate);
    await recordToolTrace(db,{
      tool:toolName,role:actor.role,status:"ok",
      source:result?.source || "deterministic",
      guarded:result?.guarded || null,
      durationMs:Date.now() - startedAt
    });
    return result;
  } catch (err) {
    await recordToolTrace(db,{
      tool:String(toolName || "unknown"),role:String(actor?.role || "unknown"),
      status:"error:" + String(err?.message || "failed"),
      source:"error",guarded:null,durationMs:Date.now() - startedAt
    });
    throw err;
  }
}

async function dispatchToolCore(db,actor,toolName,args,generate) {

  if (toolName === "prepare_lesson_pack") {
    return studio(db,actor,{...args,action:"prepare-pack"},generate);
  }
  if (toolName === "publish_lesson_pack") {
    return studio(db,actor,{...args,action:"publish-pack"},generate);
  }
  if (toolName === "draft_lesson_questions") {
    const res = await studio(db,actor,{...args,action:"generate-questions"},generate);
    return {...res,requiresTeacherSave:true};
  }
  if (toolName === "revise_question_draft") {
    const res = await studio(db,actor,{...args,action:"revise-question"},generate);
    return {...res,requiresTeacherSave:true};
  }
  if (toolName === "record_teacher_review") {
    return studio(db,actor,{...args,action:"review"},generate);
  }
  if (toolName === "get_approved_lesson_context") {
    const {releaseRow,packRow} = await resolveActorRelease(db,actor,args);
    const snapshot = JSON.parse(releaseRow.content);
    const items = packRow
      ? (() => {
          const p = JSON.parse(packRow.content);
          return [
            ...p.practice.map(x => ({idx:x.idx,mode:"practice",prompt:snapshot.questions[x.idx].prompt,...(actor.role === "teacher" ? {answer:snapshot.questions[x.idx].answer} : {})})),
            ...p.homework.map(x => ({idx:x.idx,mode:"homework",prompt:snapshot.questions[x.idx].prompt,...(actor.role === "teacher" ? {answer:snapshot.questions[x.idx].answer} : {})}))
          ];
        })()
      : snapshot.questions.map((q,idx) => ({
          idx,
          mode:q.mode || (snapshot.questions.length === 1 ? "both" : idx < Math.ceil(snapshot.questions.length / 2) ? "practice" : "homework"),
          prompt:q.prompt,
          ...(actor.role === "teacher" ? {answer:q.answer} : {})
        }));
    return {
      release:releaseRow.sequence,
      classId:releaseRow.class_id,
      lessonId:releaseRow.lesson,
      ...(packRow ? {packId:packRow.id,packStatus:packRow.status} : {}),
      title:snapshot.title,
      goal:snapshot.goal,
      body:snapshot.body,
      approvedAt:releaseRow.approved_at,
      questions:items
    };
  }
  if (toolName === "teach_approved_lesson") {
    requireValue(actor.owner,"forbidden",403);
    const studentQuestion = args.studentQuestion ? field(args.studentQuestion,400) : "";
    if (studentQuestion) requireValue(!piiPattern.test(studentQuestion),"personal-info",422);
    const {releaseRow,packRow} = await resolveActorRelease(db,actor,args);
    const snapshot = JSON.parse(releaseRow.content);
    const priorAnswers = await db.all(
      "SELECT a.mode,a.idx,a.answer,a.attempt,a.first_answer,a.first_verdict,COALESCE(v.verdict,a.verdict) AS verdict,COALESCE(v.feedback,a.feedback) AS feedback,COALESCE(v.revision,0) AS revision,COALESCE(v.score,CASE a.verdict WHEN 'correct' THEN 20 WHEN 'partial' THEN 10 WHEN 'incorrect' THEN 0 END) AS score FROM studio_progress a LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) WHERE a.release_id=? AND a.learner=? ORDER BY a.idx",
      [releaseRow.sequence,actor.owner]
    );
    const struggles = priorAnswers.filter(a => ["incorrect","partial"].includes(a.verdict)).length;
    const learnerLevel = struggles > 0 ? "needs-support" : priorAnswers.some(a => a.verdict === "correct") ? "standard" : "introductory";
    const tasks = packRow
      ? (() => {
          const p = JSON.parse(packRow.content);
          return [
            ...p.practice.map(x => ({idx:x.idx,mode:"practice",prompt:snapshot.questions[x.idx].prompt})),
            ...p.homework.map(x => ({idx:x.idx,mode:"homework",prompt:snapshot.questions[x.idx].prompt}))
          ];
        })()
      : snapshot.questions.flatMap((q,idx) => {
          const placement = q.mode || (snapshot.questions.length === 1 ? "both" : idx < Math.ceil(snapshot.questions.length / 2) ? "practice" : "homework");
          return (placement === "both" ? ["practice","homework"] : [placement]).map(mode => ({idx,mode,prompt:q.prompt}));
        });
    const unsolvedRefs = tasks
      .filter(t => !priorAnswers.some(a => a.mode === t.mode && a.idx === t.idx && a.verdict === "correct"))
      .map(t => snapshot.questions[t.idx].answer);

    let text = snapshot.body;
    let source = "approved-lesson";
    let guarded = null;
    if (typeof generate === "function") {
      try {
        const instruction = studentQuestion
          ? "سؤال دانش‌آموز: " + studentQuestion + " (سطح دانش‌آموز: " + learnerLevel + "). بدون لو دادن جواب سؤال‌های تمرین توضیح بده."
          : "توضیح درس را متناسب با سطح " + learnerLevel + " ارائه بده و جواب سؤال‌های تمرین را لو نده.";
        const out = await generate("teach",instruction,{
          title:snapshot.title,
          goal:snapshot.goal,
          body:snapshot.body,
          learnerLevel,
          studentQuestion:studentQuestion || undefined
        });
        const checked = guardTutorOutput(out?.text,unsolvedRefs,snapshot.body);
        text = checked.text;
        guarded = checked.guarded;
        source = guarded ? "safety-guard" : "model";
      } catch {
        text = snapshot.body;
        source = "approved-lesson";
      }
    }
    return {
      text,
      source,
      ...(guarded ? {guarded} : {}),
      learnerLevel,
      release:releaseRow.sequence,
      ...(packRow ? {packId:packRow.id} : {}),
      tasks,
      answers:priorAnswers
    };
  }
  if (toolName === "submit_student_answer") {
    const answerText = field(args.answer,1200);
    requireValue(!piiPattern.test(answerText),"personal-info",422);
    const {releaseRow} = await resolveActorRelease(db,actor,args);
    const snapshot = JSON.parse(releaseRow.content);
    const targetQ = Number.isInteger(args.idx) ? snapshot.questions[args.idx] : null;
    const guardedGenerate = typeof generate === "function" ? async (kind,instruction,current) => {
      const raw = await generate(kind,instruction,current);
      if (kind === "grade" && raw && typeof raw.feedback === "string" && targetQ) {
        const fallbackHint = "مثال درس «" + snapshot.title + "» را مرور کن و قدم‌به‌قدم دوباره امتحان کن.";
        const checked = guardTutorOutput(raw.feedback,[targetQ.answer],fallbackHint);
        return {...raw,feedback:checked.text};
      }
      return raw;
    } : undefined;
    const res = await studio(db,actor,{...args,action:"answer"},guardedGenerate);
    const currentRow = res.answers.find(a => a.mode === args.mode && a.idx === args.idx);
    return {
      ...res,
      current:currentRow || null,
      queuedForTeacherReview:currentRow?.verdict === "review",
      suggestHumanEscalation:Boolean(currentRow && currentRow.attempt >= 3 && ["incorrect","partial"].includes(currentRow.verdict))
    };
  }
  if (toolName === "get_progress_report") {
    if (actor.role === "student") {
      requireValue(actor.owner,"forbidden",403);
      const rooms = (actor.classes || []).map(c => String(c.id));
      if (!rooms.length) return {role:"student",results:[],summary:summarizeReport([])};
      const rows = await db.all(
        "SELECT a.release_id,a.learner,a.name,a.mode,a.idx,a.answer,a.answered_at,a.first_answer,a.first_verdict,a.attempt,COALESCE(v.verdict,a.verdict) AS verdict,COALESCE(v.feedback,a.feedback) AS feedback,COALESCE(v.revision,0) AS revision,COALESCE(v.score,CASE a.verdict WHEN 'correct' THEN 20 WHEN 'partial' THEN 10 WHEN 'incorrect' THEN 0 END) AS score,json_extract(r.content,'$.title') AS title,json_extract(r.content,'$.questions['||a.idx||'].prompt') AS prompt FROM studio_progress a LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) JOIN studio_releases r ON a.release_id=r.sequence WHERE a.learner=? AND r.class_id IN (" + rooms.map(() => "?").join(",") + ") ORDER BY a.answered_at DESC",
        [actor.owner,...rooms]
      );
      return {role:"student",results:rows,summary:summarizeReport(rows)};
    }
    const rows = await studio(db,actor,{action:"report"},generate);
    return {role:actor.role,results:rows,summary:summarizeReport(rows)};
  }
  if (toolName === "escalate_to_human") {
    const category = args.category;
    requireValue(["stuck-learning","child-safety","teacher-review-request"].includes(category),"invalid",400);
    const rooms = (actor.classes || []).map(c => String(c.id));
    let learnerId = actor.owner;
    let targetClassId = args.classId ? String(args.classId) : (rooms.length === 1 ? rooms[0] : null);
    if (actor.role === "student") {
      requireValue(actor.owner,"forbidden",403);
      requireValue(targetClassId && rooms.includes(targetClassId),"no-class",404);
    } else if (actor.role === "parent") {
      const child = args.learner ? String(args.learner) : (actor.children?.length === 1 ? actor.children[0] : null);
      requireValue(child && actor.children?.includes(child),"forbidden",403);
      learnerId = child;
      targetClassId = targetClassId || "family";
    } else {
      requireValue(targetClassId && rooms.includes(targetClassId),"forbidden",403);
      learnerId = field(String(args.learner || ""),64);
    }
    const releaseId = Number.isSafeInteger(args.release) && args.release > 0 ? args.release : null;
    const now = Date.now();
    const recent = await db.all(
      "SELECT id,status,created_at FROM studio_escalations WHERE class_id=? AND learner=? AND category=? AND status='open' AND created_at>? ORDER BY created_at DESC LIMIT 1",
      [targetClassId,learnerId,category,now - 300_000]
    );
    if (recent.length) {
      return {escalationId:recent[0].id,status:recent[0].status,category,classId:targetClassId,deduplicated:true};
    }
    const escId = "esc-" + now.toString(36) + "-" + Math.abs(Math.floor(Math.random() * 1e6)).toString(36);
    await db.run(
      "INSERT INTO studio_escalations(id,class_id,release_id,learner,category,status,created_at,resolved_at) VALUES(?,?,?,?,?,'open',?,NULL)",
      [escId,targetClassId,releaseId,learnerId,category,now]
    );
    return {escalationId:escId,status:"open",category,classId:targetClassId,deduplicated:false};
  }
  if (toolName === "scaffold_student_step") {
    requireValue(actor.owner,"forbidden",403);
    requireValue(["practice","homework"].includes(args.mode) && Number.isInteger(args.idx) && args.idx >= 0,"invalid",400);
    const {releaseRow,packRow} = await resolveActorRelease(db,actor,args);
    const snapshot = JSON.parse(releaseRow.content);
    const targetQ = snapshot.questions[args.idx];
    requireValue(targetQ,"invalid",400);
    if (packRow) {
      const p = JSON.parse(packRow.content);
      const allowed = (args.mode === "practice" ? p.practice : p.homework).some(x => x.idx === args.idx);
      requireValue(allowed,"invalid",400);
    }
    const [closed] = await db.all(
      "SELECT revision FROM studio_reviews WHERE release_id=? AND learner=? AND mode=? AND idx=?",
      [releaseRow.sequence,actor.owner,args.mode,args.idx]
    );
    requireValue(!closed,"already-closed",409,{message:"این سؤال با نظر نهایی معلم بسته شده است."});
    const used = await db.all(
      "SELECT rung,hint_text,created_at FROM studio_scaffolds WHERE release_id=? AND learner=? AND mode=? AND idx=? ORDER BY rung",
      [releaseRow.sequence,actor.owner,args.mode,args.idx]
    );
    const nextRung = args.rung !== undefined ? Number(args.rung) : Math.min(3,(used.at(-1)?.rung || 0) + 1);
    requireValue(Number.isInteger(nextRung) && nextRung >= 1 && nextRung <= 3,"invalid",400);
    const existing = used.find(u => u.rung === nextRung);
    if (existing) {
      return {
        release:releaseRow.sequence,mode:args.mode,idx:args.idx,rung:nextRung,maxRung:3,
        hint:existing.hint_text,source:"cached-scaffold",usedRungs:used.map(u => u.rung),
        suggestAdultHelp:nextRung === 3
      };
    }
    const fallbackByRung = {
      1:"اول صورت سؤال را با آرامش دوباره بخوان و ببین از درس «" + snapshot.title + "» کدام نکته به این سؤال مربوط است.",
      2:"یک مثال ساده‌تر از همین درس را با مهره یا شکل کوچک روی کاغذ بکش و ببین چه روشی برایش کار می‌کند؛ بعد همان روش را روی این سؤال اجرا کن.",
      3:"فقط قدم اول را بنویس: چه چیزهایی را در صورت سؤال داریم؟ اگر هنوز مطمئن نبودی، می‌توانی از معلم یا یک بزرگ‌تر بخواهی همین یک قدم را کنارت ببیند."
    };
    let hintText = fallbackByRung[nextRung];
    let source = "scaffold-ladder";
    if (typeof generate === "function") {
      try {
        const promptInstr = "برای پلهٔ " + nextRung + " از ۳ نردبان راهنمایی، یک راهنمای کوتاه فارسی بده (پله ۱: پرسش هدایت‌گر؛ پله ۲: مثال مشابه با عدد متفاوت؛ پله ۳: فقط قدم اول). هرگز جواب نهایی را نگو.";
        const out = await generate("teach",promptInstr,{
          title:snapshot.title,goal:snapshot.goal,body:snapshot.body,
          question:targetQ.prompt,rung:nextRung
        });
        const checked = guardTutorOutput(out?.text,[targetQ.answer],fallbackByRung[nextRung]);
        hintText = checked.text;
        source = checked.guarded ? "safety-guard" : "model";
      } catch {
        hintText = fallbackByRung[nextRung];
      }
    }
    await db.run(
      "INSERT OR IGNORE INTO studio_scaffolds(release_id,learner,mode,idx,rung,hint_text,created_at) VALUES(?,?,?,?,?,?,?)",
      [releaseRow.sequence,actor.owner,args.mode,args.idx,nextRung,hintText,Date.now()]
    );
    return {
      release:releaseRow.sequence,mode:args.mode,idx:args.idx,rung:nextRung,maxRung:3,
      hint:hintText,source,usedRungs:[...used.map(u => u.rung),nextRung],
      suggestAdultHelp:nextRung === 3
    };
  }
  if (toolName === "diagnose_class_misconceptions") {
    const rooms = (actor.classes || []).map(c => String(c.id));
    const targetClassId = args.classId ? String(args.classId) : (rooms.length === 1 ? rooms[0] : null);
    requireValue(targetClassId && rooms.includes(targetClassId),"forbidden",403);
    const releaseFilter = Number.isSafeInteger(args.release) && args.release > 0 ? args.release : null;
    const rows = releaseFilter
      ? await db.all(
          "SELECT a.release_id,a.learner,a.name,a.mode,a.idx,a.attempt,a.first_verdict,COALESCE(v.verdict,a.verdict) AS verdict,COALESCE(v.score,CASE a.verdict WHEN 'correct' THEN 20 WHEN 'partial' THEN 10 WHEN 'incorrect' THEN 0 END) AS score,json_extract(r.content,'$.title') AS title,json_extract(r.content,'$.questions['||a.idx||'].prompt') AS prompt FROM studio_progress a LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) JOIN studio_releases r ON a.release_id=r.sequence WHERE r.class_id=? AND r.owner=? AND a.release_id=?",
          [targetClassId,actor.owner,releaseFilter]
        )
      : await db.all(
          "SELECT a.release_id,a.learner,a.name,a.mode,a.idx,a.attempt,a.first_verdict,COALESCE(v.verdict,a.verdict) AS verdict,COALESCE(v.score,CASE a.verdict WHEN 'correct' THEN 20 WHEN 'partial' THEN 10 WHEN 'incorrect' THEN 0 END) AS score,json_extract(r.content,'$.title') AS title,json_extract(r.content,'$.questions['||a.idx||'].prompt') AS prompt FROM studio_progress a LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) JOIN studio_releases r ON a.release_id=r.sequence WHERE r.class_id=? AND r.owner=?",
          [targetClassId,actor.owner]
        );
    const scaffolds = await db.all(
      "SELECT s.release_id,s.mode,s.idx,COUNT(*) AS count FROM studio_scaffolds s JOIN studio_releases r ON s.release_id=r.sequence WHERE r.class_id=? AND r.owner=? GROUP BY s.release_id,s.mode,s.idx",
      [targetClassId,actor.owner]
    );
    const openEscalations = await db.all(
      "SELECT learner,category,created_at FROM studio_escalations WHERE class_id=? AND status='open' ORDER BY created_at DESC",
      [targetClassId]
    );
    const byQuestion = new Map();
    const byStudent = new Map();
    for (const row of rows) {
      const qKey = row.release_id + ":" + row.mode + ":" + row.idx;
      if (!byQuestion.has(qKey)) {
        byQuestion.set(qKey,{release:row.release_id,title:row.title,mode:row.mode,idx:row.idx,prompt:row.prompt,total:0,struggled:0,attemptsSum:0,scaffoldCount:0});
      }
      const qStat = byQuestion.get(qKey);
      qStat.total++;
      qStat.attemptsSum += row.attempt || 1;
      if (["incorrect","partial","review"].includes(row.verdict) || ["incorrect","partial"].includes(row.first_verdict)) qStat.struggled++;
      if (!byStudent.has(row.learner)) byStudent.set(row.learner,{learner:row.learner,name:row.name,struggledCount:0,maxAttempts:1,needsReview:0});
      const sStat = byStudent.get(row.learner);
      sStat.maxAttempts = Math.max(sStat.maxAttempts,row.attempt || 1);
      if (["incorrect","partial"].includes(row.verdict)) sStat.struggledCount++;
      if (row.verdict === "review") sStat.needsReview++;
    }
    for (const sc of scaffolds) {
      const qKey = sc.release_id + ":" + sc.mode + ":" + sc.idx;
      if (byQuestion.has(qKey)) byQuestion.get(qKey).scaffoldCount = sc.count;
    }
    const hardestQuestions = [...byQuestion.values()].map(q => ({
      ...q,
      struggleRate:q.total ? Number((q.struggled / q.total).toFixed(2)) : 0,
      avgAttempts:q.total ? Number((q.attemptsSum / q.total).toFixed(2)) : 1
    })).sort((a,b) => b.struggleRate - a.struggleRate || b.scaffoldCount - a.scaffoldCount).slice(0,5);

    const escLearners = new Set(openEscalations.map(e => e.learner));
    const studentsNeedingAttention = [...byStudent.values()]
      .filter(s => s.struggledCount > 0 || s.needsReview > 0 || s.maxAttempts >= 2 || escLearners.has(s.learner))
      .map(s => ({...s,hasOpenEscalation:escLearners.has(s.learner)}));

    const remedialPlan = hardestQuestions.length && hardestQuestions[0].struggleRate > 0
      ? "پیشنهاد بازآموزی کلاسی: ابتدا روی «" + hardestQuestions[0].title + "» (سؤال #" + (hardestQuestions[0].idx + 1) + " با نرخ چالش " + Math.round(hardestQuestions[0].struggleRate * 100) + "٪) یک مثال عینی مشترک حل کنید."
      : "عملکرد ثبت‌شدهٔ کلاس پایدار است؛ می‌توان تمرین انتقال با مثال تازه ارائه داد.";

    return {
      classId:targetClassId,
      totalSubmissions:rows.length,
      hardestQuestions,
      studentsNeedingAttention,
      openEscalationsCount:openEscalations.length,
      remedialPlan
    };
  }
  if (toolName === "plan_spaced_review") {
    const rooms = (actor.classes || []).map(c => String(c.id));
    requireValue(rooms.length > 0,"no-class",404);
    const targetLearner = actor.role === "student" ? actor.owner : field(String(args.learner || ""),64);
    requireValue(targetLearner,"forbidden",403);
    const now = Number.isSafeInteger(args.now) && args.now > 0 ? args.now : Date.now();
    const dayMs = 86_400_000;
    const rows = await db.all(
      "SELECT a.release_id,a.mode,a.idx,a.attempt,a.answered_at,a.first_verdict,COALESCE(v.verdict,a.verdict) AS verdict,json_extract(r.content,'$.title') AS title,json_extract(r.content,'$.questions['||a.idx||'].prompt') AS prompt FROM studio_progress a LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) JOIN studio_releases r ON a.release_id=r.sequence WHERE a.learner=? AND r.class_id IN (" + rooms.map(() => "?").join(",") + ")" + (actor.role === "teacher" ? " AND r.owner=?" : "") + " ORDER BY a.answered_at DESC",
      actor.role === "teacher" ? [targetLearner,...rooms,actor.owner] : [targetLearner,...rooms]
    );
    const lastActivityAt = rows.length ? Math.max(...rows.map(r => r.answered_at || 0)) : null;
    const absenceDays = lastActivityAt ? Math.max(0,Math.floor((now - lastActivityAt) / dayMs)) : 0;
    const candidates = rows.map(r => {
      const daysSince = Math.max(0,Math.floor((now - (r.answered_at || now)) / dayMs));
      const intervalDays = ["incorrect","partial"].includes(r.verdict) ? 1 : ((r.attempt || 1) > 1 || r.first_verdict !== "correct") ? 3 : 7;
      const due = daysSince >= intervalDays || ["incorrect","partial"].includes(r.verdict);
      const priority = ["incorrect","partial"].includes(r.verdict) ? 0 : intervalDays === 3 ? 1 : 2;
      return {
        release:r.release_id,title:r.title,mode:r.mode,idx:r.idx,prompt:r.prompt,
        verdict:r.verdict,daysSince,intervalDays,due,priority,
        reason:priority === 0 ? "پاسخ قبلی نیاز به مرور داشت" : priority === 1 ? "با تلاش دوباره یا کمک حل شد" : "سررسید تثبیت یادداری"
      };
    }).filter(c => c.due).sort((a,b) => a.priority - b.priority || b.daysSince - a.daysSince).slice(0,3);

    return {
      learner:targetLearner,
      absenceDays,
      returningAfterAbsence:absenceDays >= 3,
      queue:candidates,
      summary:candidates.length
        ? (absenceDays >= 3 ? "خوش برگشتی پس از " + absenceDays + " روز! " : "") + candidates.length + " سؤال کوتاه برای مرور زمان‌بندی‌شده آماده است."
        : "همهٔ درس‌های بررسی‌شده در وضعیت پایدارند و مرور عقب‌افتاده‌ای وجود ندارد."
    };
  }
  if (toolName === "record_pedagogical_praise") {
    const rooms = (actor.classes || []).map(c => String(c.id));
    const classId = String(args.classId || (rooms.length === 1 ? rooms[0] : ""));
    requireValue(classId && rooms.includes(classId),"forbidden",403);
    const learner = field(String(args.learner || ""),64);
    const trait = args.trait;
    requireValue(["persistence","curiosity","accuracy","help-seeking","growth"].includes(trait),"invalid",400);
    const message = field(args.message,350);
    requireValue(!piiPattern.test(message),"personal-info",422);
    const visibleToParent = args.visibleToParent !== false ? 1 : 0;
    const now = Date.now();
    const noteId = "ped-" + now.toString(36) + "-" + Math.abs(Math.floor(Math.random() * 1e6)).toString(36);
    await db.run(
      "INSERT INTO studio_pedagogy_notes(id,class_id,learner,author,author_role,kind,trait,message,visible_to_parent,visible_to_student,created_at) VALUES(?,?,?,?,?,'praise',?,?,?,1,?)",
      [noteId,classId,learner,actor.owner,"teacher",trait,message,visibleToParent,now]
    );
    return {noteId,kind:"praise",classId,learner,trait,message,visibleToParent:Boolean(visibleToParent),createdAt:now};
  }
  if (toolName === "set_learning_habit_or_break") {
    const rooms = (actor.classes || []).map(c => String(c.id));
    const classId = args.classId ? String(args.classId) : (rooms.length === 1 ? rooms[0] : null);
    requireValue(classId && rooms.includes(classId),"no-class",404);
    const learner = actor.role === "student" ? actor.owner : field(String(args.learner || ""),64);
    requireValue(learner,"forbidden",403);
    const mood = args.mood || "calm";
    requireValue(["calm","tired","frustrated","curious"].includes(mood),"invalid",400);
    const habit = args.habit ? field(args.habit,240) : "";
    if (habit) requireValue(!piiPattern.test(habit),"personal-info",422);
    const responses = {
      tired:"اشکالی ندارد اگر خسته شدی؛ یک استراحت ۵ دقیقه‌ای بکن، آب بنوش و هر وقت آماده بودی بدون از دست رفتن تلاشت برگرد.",
      frustrated:"وقتی سؤالی سخت است، کلافه‌شدن طبیعی است. نفس عمیق بکش؛ بعد از استراحت کوتاه با یک قدم خیلی کوچک دوباره امتحان می‌کنیم.",
      curious:"این کنجکاوی عالی است! یک سؤال کوتاه انتخاب کن و با حوصله بررسی‌اش کنیم.",
      calm:"عالی؛ با آرامش و بدون عجله قدم‌به‌قدم پیش می‌رویم."
    };
    const message = habit || responses[mood];
    const now = Date.now();
    const noteId = "hab-" + now.toString(36) + "-" + Math.abs(Math.floor(Math.random() * 1e6)).toString(36);
    await db.run(
      "INSERT INTO studio_pedagogy_notes(id,class_id,learner,author,author_role,kind,trait,message,visible_to_parent,visible_to_student,created_at) VALUES(?,?,?,?,?,'habit-goal',?,?,1,1,?)",
      [noteId,classId,learner,actor.owner,actor.role,mood,message,now]
    );
    return {
      noteId,kind:"habit-goal",classId,learner,mood,
      supportiveMessage:responses[mood],
      habit:message,
      gradePenalty:false,
      suggestShortBreak:["tired","frustrated"].includes(mood),
      createdAt:now
    };
  }
  if (toolName === "share_family_guidance") {
    const rooms = (actor.classes || []).map(c => String(c.id));
    const classId = String(args.classId || (rooms.length === 1 ? rooms[0] : ""));
    requireValue(classId && rooms.includes(classId),"forbidden",403);
    const learner = field(String(args.learner || ""),64);
    const topic = field(args.topic,120);
    const activity = field(args.activity,350);
    requireValue(!piiPattern.test(topic) && !piiPattern.test(activity),"personal-info",422);
    const now = Date.now();
    const noteId = "fam-" + now.toString(36) + "-" + Math.abs(Math.floor(Math.random() * 1e6)).toString(36);
    await db.run(
      "INSERT INTO studio_pedagogy_notes(id,class_id,learner,author,author_role,kind,trait,message,visible_to_parent,visible_to_student,created_at) VALUES(?,?,?,?,?,'family-tip',?,?,1,0,?)",
      [noteId,classId,learner,actor.owner,"teacher",topic,activity,now]
    );
    return {noteId,kind:"family-tip",classId,learner,topic,activity,visibleToParent:true,visibleToStudent:false,createdAt:now};
  }
  if (toolName === "get_pedagogical_journal") {
    if (actor.role === "student") {
      requireValue(actor.owner,"forbidden",403);
      const notes = await db.all(
        "SELECT id,class_id AS classId,kind,trait,message,created_at AS createdAt FROM studio_pedagogy_notes WHERE learner=? AND visible_to_student=1 ORDER BY created_at DESC LIMIT 30",
        [actor.owner]
      );
      return {role:"student",notes};
    }
    if (actor.role === "parent") {
      const children = actor.children || [];
      if (!children.length) return {role:"parent",notes:[]};
      const notes = await db.all(
        "SELECT id,class_id AS classId,learner,kind,trait,message,created_at AS createdAt FROM studio_pedagogy_notes WHERE learner IN (" + children.map(() => "?").join(",") + ") AND visible_to_parent=1 ORDER BY created_at DESC LIMIT 50",
        children
      );
      return {role:"parent",notes};
    }
    const rooms = (actor.classes || []).map(c => String(c.id));
    if (!rooms.length) return {role:"teacher",notes:[],openEscalations:[]};
    const scopedRooms = args.classId ? (rooms.includes(String(args.classId)) ? [String(args.classId)] : []) : rooms;
    requireValue(scopedRooms.length > 0,"forbidden",403);
    const placeholders = scopedRooms.map(() => "?").join(",");
    const notes = await db.all(
      "SELECT id,class_id AS classId,learner,author_role AS authorRole,kind,trait,message,visible_to_parent AS visibleToParent,visible_to_student AS visibleToStudent,created_at AS createdAt FROM studio_pedagogy_notes WHERE class_id IN (" + placeholders + ") ORDER BY created_at DESC LIMIT 60",
      scopedRooms
    );
    const openEscalations = await db.all(
      "SELECT id,class_id AS classId,release_id AS releaseId,learner,category,status,created_at AS createdAt FROM studio_escalations WHERE class_id IN (" + placeholders + ") AND status='open' ORDER BY created_at DESC",
      scopedRooms
    );
    return {role:"teacher",notes,openEscalations};
  }
  if (toolName === "resolve_escalation") {
    const escId = field(String(args.escalationId || ""),80);
    const rooms = (actor.classes || []).map(c => String(c.id));
    const [row] = await db.all("SELECT id,class_id,release_id,learner,category,status,created_at,resolved_at FROM studio_escalations WHERE id=?",[escId]);
    requireValue(row,"missing",404);
    requireValue(rooms.includes(String(row.class_id)),"forbidden",403);
    requireValue(row.status === "open","already-resolved",409,{message:"این ارجاع قبلاً بسته شده است."});
    const note = args.resolutionNote !== undefined && String(args.resolutionNote).trim() !== "" ? field(args.resolutionNote,350) : "";
    if (note) requireValue(!piiPattern.test(note),"personal-info",422);
    const now = Date.now();
    const changed = await db.run("UPDATE studio_escalations SET status='resolved',resolved_at=? WHERE id=? AND status='open'",[now,escId]);
    requireValue(changed,"already-resolved",409);
    if (note) {
      const noteId = "res-" + now.toString(36) + "-" + Math.abs(Math.floor(Math.random() * 1e6)).toString(36);
      await db.run(
        "INSERT INTO studio_pedagogy_notes(id,class_id,learner,author,author_role,kind,trait,message,visible_to_parent,visible_to_student,created_at) VALUES(?,?,?,?,?,'habit-goal','growth',?,0,0,?)",
        [noteId,String(row.class_id),row.learner,actor.owner,"teacher",note,now]
      );
    }
    return {escalationId:row.id,classId:String(row.class_id),learner:row.learner,category:row.category,status:"resolved",resolvedAt:now};
  }
  if (toolName === "get_teacher_action_queue") {
    const rooms = (actor.classes || []).map(c => String(c.id));
    if (!rooms.length) return {openEscalations:[],pendingReviews:[],draftPacks:[],summary:{openEscalationCount:0,childSafetyCount:0,pendingReviewCount:0,draftPackCount:0}};
    const scopedRooms = args.classId ? (rooms.includes(String(args.classId)) ? [String(args.classId)] : []) : rooms;
    requireValue(scopedRooms.length > 0,"forbidden",403);
    const placeholders = scopedRooms.map(() => "?").join(",");
    const openEscalations = await db.all(
      "SELECT id,class_id AS classId,release_id AS releaseId,learner,category,status,created_at AS createdAt FROM studio_escalations WHERE class_id IN (" + placeholders + ") AND status='open' ORDER BY CASE category WHEN 'child-safety' THEN 0 WHEN 'teacher-review-request' THEN 1 ELSE 2 END, created_at ASC",
      scopedRooms
    );
    const pendingReviews = await db.all(
      "SELECT a.release_id AS release,r.class_id AS classId,a.learner,a.name,a.mode,a.idx,a.attempt,a.answer,a.answered_at AS answeredAt,json_extract(r.content,'$.title') AS title,json_extract(r.content,'$.questions['||a.idx||'].prompt') AS prompt FROM studio_progress a LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) JOIN studio_releases r ON a.release_id=r.sequence WHERE r.class_id IN (" + placeholders + ") AND r.owner=? AND COALESCE(v.verdict,a.verdict)='review' ORDER BY a.answered_at ASC LIMIT 50",
      [...scopedRooms,actor.owner]
    );
    const draftPacks = await db.all(
      "SELECT id AS packId,release_id AS release,class_id AS classId,title,created_at AS createdAt FROM studio_packs WHERE class_id IN (" + placeholders + ") AND owner=? AND status='draft' ORDER BY created_at DESC LIMIT 30",
      [...scopedRooms,actor.owner]
    );
    return {
      openEscalations,
      pendingReviews,
      draftPacks,
      summary:{
        openEscalationCount:openEscalations.length,
        childSafetyCount:openEscalations.filter(e => e.category === "child-safety").length,
        pendingReviewCount:pendingReviews.length,
        draftPackCount:draftPacks.length
      }
    };
  }
  if (toolName === "get_student_mastery_profile") {
    let targetLearner;
    let rows;
    if (actor.role === "student") {
      requireValue(actor.owner,"forbidden",403);
      targetLearner = actor.owner;
      const rooms = (actor.classes || []).map(c => String(c.id));
      if (!rooms.length) return {learner:targetLearner,lessons:[],overallMastery:null,retryImprovedCount:0,scaffoldCount:0};
      rows = await db.all(
        "SELECT a.release_id,a.mode,a.idx,a.attempt,a.first_verdict,COALESCE(v.verdict,a.verdict) AS verdict,COALESCE(v.score,CASE a.verdict WHEN 'correct' THEN 20 WHEN 'partial' THEN 10 WHEN 'incorrect' THEN 0 END) AS score,json_extract(r.content,'$.title') AS title FROM studio_progress a LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) JOIN studio_releases r ON a.release_id=r.sequence WHERE a.learner=? AND r.class_id IN (" + rooms.map(() => "?").join(",") + ")",
        [targetLearner,...rooms]
      );
    } else if (actor.role === "parent") {
      const children = actor.children || [];
      targetLearner = args.learner ? String(args.learner).trim() : (children.length === 1 ? children[0] : "");
      requireValue(targetLearner && children.includes(targetLearner),"forbidden",403);
      rows = await db.all(
        "SELECT a.release_id,a.mode,a.idx,a.attempt,a.first_verdict,COALESCE(v.verdict,a.verdict) AS verdict,COALESCE(v.score,CASE a.verdict WHEN 'correct' THEN 20 WHEN 'partial' THEN 10 WHEN 'incorrect' THEN 0 END) AS score,json_extract(r.content,'$.title') AS title FROM studio_progress a LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) JOIN studio_releases r ON a.release_id=r.sequence WHERE a.learner=?",
        [targetLearner]
      );
    } else {
      const rooms = (actor.classes || []).map(c => String(c.id));
      requireValue(rooms.length > 0,"forbidden",403);
      targetLearner = field(String(args.learner || ""),64);
      rows = await db.all(
        "SELECT a.release_id,a.mode,a.idx,a.attempt,a.first_verdict,COALESCE(v.verdict,a.verdict) AS verdict,COALESCE(v.score,CASE a.verdict WHEN 'correct' THEN 20 WHEN 'partial' THEN 10 WHEN 'incorrect' THEN 0 END) AS score,json_extract(r.content,'$.title') AS title FROM studio_progress a LEFT JOIN studio_reviews v USING(release_id,learner,mode,idx) JOIN studio_releases r ON a.release_id=r.sequence WHERE a.learner=? AND r.class_id IN (" + rooms.map(() => "?").join(",") + ") AND r.owner=?",
        [targetLearner,...rooms,actor.owner]
      );
    }
    const [scRow] = await db.all("SELECT COUNT(*) AS count FROM studio_scaffolds WHERE learner=?",[targetLearner]);
    const byLesson = new Map();
    let retryImprovedCount = 0;
    for (const r of rows) {
      if (!byLesson.has(r.release_id)) byLesson.set(r.release_id,{release:r.release_id,title:r.title,total:0,scoredCount:0,scoreSum:0,correct:0,pendingReview:0});
      const st = byLesson.get(r.release_id);
      st.total++;
      if (typeof r.score === "number") { st.scoredCount++; st.scoreSum += r.score; }
      if (r.verdict === "correct") st.correct++;
      if (r.verdict === "review") st.pendingReview++;
      if ((r.attempt || 1) > 1 && r.first_verdict !== "correct" && r.verdict === "correct") retryImprovedCount++;
    }
    const lessons = [...byLesson.values()].map(l => {
      const pct = l.scoredCount ? Math.round((l.scoreSum / (l.scoredCount * 20)) * 100) : null;
      const level = pct === null ? "pending" : pct >= 85 ? "mastered" : pct >= 50 ? "developing" : "needs-support";
      return {release:l.release,title:l.title,total:l.total,correct:l.correct,pendingReview:l.pendingReview,masteryPercent:pct,level};
    });
    const scoredLessons = lessons.filter(l => typeof l.masteryPercent === "number");
    const overallMastery = scoredLessons.length ? Math.round(scoredLessons.reduce((a,b) => a + b.masteryPercent,0) / scoredLessons.length) : null;
    return {learner:targetLearner,lessons,overallMastery,retryImprovedCount,scaffoldCount:Number(scRow?.count || 0)};
  }
  requireValue(false,"unknown-tool",404);
}

module.exports = {
  toolDefinitions,
  sensitiveTools,
  listToolsForRole,
  toOpenAITools,
  validateToolArgs,
  dispatchTool,
  proposeToolAction,
  confirmToolAction,
  buildLearnerMemoryPrompt,
  getToolTelemetry,
  guardTutorOutput,
  leaksReferenceAnswer
};
