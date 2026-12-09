# قرارداد بک‌اند و ابزارهای ایجنت «استاد رضایی» (SLVR)

این سند مرجع رسمی قرارداد APIهای بک‌اند (سرور مدرسه روی Node.js + SQLite و نسخهٔ آزمایشی عمومی روی Cloudflare Worker + Durable Object) برای اتصال رابط کاربری توسط **Codex** است.

---

## ۱. احراز هویت، ثبت‌نام با دعوت و نشست (فقط سرور مدرسه)

همهٔ مسیرهای زیر فقط در سرور مدرسه (`madar/server.cjs` + `madar/school.cjs`) فعال هستند و عمداً از Worker عمومی دمو جدا نگه داشته شده‌اند.

| مسیر | متد | نقش مجاز | ورودی / خروجی کلیدی | کدهای خطا |
| :--- | :--- | :--- | :--- | :--- |
| `/api/school/register` | `POST` | عمومی (با دعوت) | ورودی: `{"inviteCode","name","username","password"}` ← خروجی `201 {"ok":true}` + کوکی `madar_session` | `422 invalid-invite`, `422 username-format`, `422 password-length`, `409 username-taken`, `429 rate` |
| `/api/school/login` | `POST` | عمومی | ورودی: `{"username","password"}` ← `200 {"ok":true}` + کوکی `madar_session` | `401 login`, `429 rate` |
| `/api/school/logout` | `POST` | کاربر واردشده | ابطال فوری نشست سمت سرور و پاک‌کردن کوکی ← `200 {"ok":true}` | `401 session` |
| `/api/school/create-invite` | `POST` | `admin`, `teacher` | ورودی: `{"role","classId?","studentId?","expiresInHours?"}` ← `201 {id,inviteCode,role,classId,studentId,expiresAt}` | `400 invalid`, `403 forbidden` |
| `/api/school/bulk-invites` | `POST` | `admin`, `teacher` | ورودی: `{"classId","count":1..30,"expiresInHours?"}` ← `201 {classId,role:"student",count,expiresAt,invites:[{id,inviteCode}]}` | `400 invalid`, `403 forbidden` |
| `/api/school/invites` | `GET` | `admin`, `teacher` | فهرست متادیتای دعوت‌ها (هرگز کد دعوت یا هش برگردانده نمی‌شود) ← `200 {invites:[...]}` | `403 forbidden` |
| `/api/school/revoke-invite` | `POST` | `admin`, `teacher` | ورودی: `{"id"}` ← `200 {"ok":true}` | `403 forbidden`, `404 invalid-invite` |

---

## ۲. مدیریت کلاس، خروجی اکسل، ممیزی و سلامت سیستم (فقط سرور مدرسه)

| مسیر | متد | نقش مجاز | توضیح |
| :--- | :--- | :--- | :--- |
| `/api/school/class-roster?classId=ID` | `GET` | `teacher` (کلاس خود), `admin` | فهرست دانش‌آموزان کلاس + شمار پاسخ‌ها و پاسخ‌های درست + تعداد دعوت‌های باز |
| `/api/school/remove-student` | `POST` | `teacher` (کلاس خود), `admin` | ورودی `{"classId","studentId"}`؛ حذف از عضویت کلاس بدون حذف سوابق و نمرات قبلی |
| `/api/school/export-csv?classId=&release=` | `GET` | `teacher`, `admin` | خروجی `text/csv; charset=utf-8` با BOM برای اکسل و محافظت در برابر CSV Formula Injection |
| `/api/school/audit?limit=100` | `GET` | `admin` | آخرین رویدادهای امنیتی و مدیریتی (`audit.jsonl`) بدون هیچ رمز، توکن یا کد دعوت |
| `/api/health` | `GET` | عمومی | سلامت سرویس و پایگاه‌داده: `{"ok":true,"uptimeSec":...,"db":"ok","aiConfigured":...,"mode":"school-server"}` |

---

## ۳. هارنس ۲۰ ابزارهٔ استاد رضایی (نسخهٔ ۲ — سرور مدرسه + Cloudflare Worker)

- **فهرست ابزارهای مجاز نقش جاری:**
  - سرور مدرسه: `GET /api/school/agent-tools` (و `?format=openai` برای خروجی استاندارد JSON Schema / Function Calling)
  - Cloudflare Worker: `POST /api/studio` یا `POST /api/public-studio` با `{"action":"list-tools","format":"openai"}`
- **اجرای ابزار:**
  - سرور مدرسه: `POST /api/school/agent-tools` با `{"tool":"<name>","args":{...}}`
  - Cloudflare Worker: `POST /api/studio` یا `POST /api/public-studio` با `{"action":"call-tool","tool":"<name>","args":{...}}`
- **تأیید دو-مرحله‌ای ابزارهای حساس (`Human-in-the-Loop`):**
  - سرور مدرسه: `POST /api/school/agent-tools/confirm` با `{"confirmToken":"cfm-..."}`
  - Cloudflare Worker: `POST /api/studio` با `{"action":"confirm-tool","confirmToken":"cfm-..."}`
- **تله‌متری ناشناس اجرای ابزارها (فقط `teacher` و `admin`):**
  - سرور مدرسه: `GET /api/school/telemetry?limit=200`
  - Cloudflare Worker: `POST /api/studio` با `{"action":"telemetry","limit":200}`

| # | نام ابزار | نقش مجاز | کارکرد |
| :-: | :--- | :--- | :--- |
| 1 | `get_approved_lesson_context` | `teacher`, `student` | خواندن نسخهٔ منتشرشدهٔ درس (پاسخ مرجع فقط برای معلم) |
| 2 | `teach_approved_lesson` | `student` | تدریس متناسب با سطح دانش‌آموز با گارد عدم افشای جواب |
| 3 | `prepare_lesson_pack` | `teacher` | آماده‌سازی پیش‌نویس تمرین و تکلیف از سؤال‌های تأییدشده (رفع ابهام + گزارش کمبود دقیق) |
| 4 | `publish_lesson_pack` | `teacher` | انتشار بستهٔ تمرین/تکلیف فقط با تأیید صریح معلم (`approved: true`) و یکتایی |
| 5 | `draft_lesson_questions` | `teacher` | تولید پیش‌نویس سؤال و پاسخ مرجع برای بازبینی معلم |
| 6 | `revise_question_draft` | `teacher` | بازنویسی پیشنهادی یک سؤال با حفظ هدف درس |
| 7 | `submit_student_answer` | `student` | ثبت پاسخ، ارزیابی (از جمله «۵» و «پنج مهره»)، حفظ پاسخ اول و فعلی، صف بررسی معلم |
| 8 | `record_teacher_review` | `teacher` | ثبت نمره و نظر نهایی معلم |
| 9 | `get_progress_report` | `teacher`, `parent`, `student` | گزارش پیشرفت با دامنهٔ دقیق نقش (والد فقط فرزند متصل) |
| 10 | `escalate_to_human` | `teacher`, `parent`, `student` | ثبت ارجاع انسانی (`stuck-learning` / `child-safety` / `teacher-review-request`) |
| 11 | `scaffold_student_step` | `student` | نردبان راهنمایی ۳ پله‌ای (`rung: 1..3`) بدون افشای جواب و بسته پس از نظر نهایی (`409 already-closed`) |
| 12 | `diagnose_class_misconceptions` | `teacher` | تشخیص سخت‌ترین سؤال‌ها، نرخ چالش، داربست‌ها و پیشنهاد بازآموزی کلاسی |
| 13 | `plan_spaced_review` | `student`, `teacher` | صف مرور فاصله‌دار حداکثر ۳ سؤالی و تشخیص بازگشت پس از غیبت |
| 14 | `record_pedagogical_praise` | `teacher` | ثبت تشویق تربیتی مبتنی بر تلاش/صفت با فیلتر PII |
| 15 | `set_learning_habit_or_break` | `student`, `teacher` | ثبت وقفهٔ کوتاه خستگی/اضطراب یا هدف عادت مطالعه (`gradePenalty: false`) |
| 16 | `share_family_guidance` | `teacher` | ارسال توصیهٔ فعالیت خانگی ۵ دقیقه‌ای (فقط برای والد، مخفی از دانش‌آموز) |
| 17 | `get_pedagogical_journal` | `teacher`, `parent`, `student` | دفترچهٔ تربیتی با تفکیک دقیق حریم هر نقش |
| 18 | `resolve_escalation` | `teacher` | بستن ارجاع انسانی باز با یادداشت رسیدگی |
| 19 | `get_teacher_action_queue` | `teacher` | کارتابل اولویت‌دار روزانه (ایمنی کودک اول، سپس بررسی‌ها و پیش‌نویس‌ها) |
| 20 | `get_student_mastery_profile` | `teacher`, `parent`, `student` | پروفایل تسلط درس‌به‌درس، نرخ بهبود در تلاش دوباره و شمار داربست‌ها |

---

## ۴. مسیر گفت‌وگوی هوشمند و متغیرهای امنیتی

- `POST /api/tutor/conversation`: درخواست‌های استاندارد معلم/دانش‌آموز/والد (آماده‌سازی بسته، کارتابل معلم، تحلیل بدفهمی، برنامهٔ مرور، وقفهٔ خستگی، سطح تسلط، توصیهٔ خانگی) را به‌صورت قطعی و بدون مصرف سهمیهٔ مدل اجرا می‌کند و `source: "agent-tool"` + `toolResult` برمی‌گرداند.
- متغیرهای محیطی امنیتی اختیاری (فقط روی سرور مدرسه):
  - `MADAR_REQUIRE_AUTH_FOR_TUTOR=1`: الزام نشست معتبر مدرسه برای `/api/tutor/ask` و `/api/tutor/conversation`.
  - `MADAR_STRICT_HISTORY_SIGNATURES=1`: پذیرش پیام‌های `assistant` در `history` صرفاً با امضای `HMAC-SHA256` معتبر (`reply.sig`).
  - `MADAR_SAFETY_WEBHOOK_URL` و `MADAR_SAFETY_WEBHOOK_SECRET`: ارسال اعلان ناشناس (بدون نام کودک و بدون متن پیام) هنگام ثبت ارجاع `child-safety` با هدر `X-Madar-Signature` و محافظت کامل در برابر SSRF.
