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
  }
];

function listToolsForRole(role) {
  return toolDefinitions.filter(t => t.allowedRoles.includes(role));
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
  const def = toolDefinitions.find(t => t.name === toolName);
  requireValue(def,"unknown-tool",404,{message:"ابزار درخواستی در فهرست ابزارهای مجاز وجود ندارد."});
  requireValue(def.allowedRoles.includes(actor.role),"forbidden",403);
  const args = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? rawArgs : {};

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
  requireValue(false,"unknown-tool",404);
}

module.exports = {toolDefinitions,listToolsForRole,dispatchTool,guardTutorOutput,leaksReferenceAnswer};
