# قرارداد API گراف مهارت‌ها، سطوح ۵گانهٔ تسلط و آزمون تشخیصی (اولویت ۲)

این سند قرارداد نهایی اولویت ۲ (الهام‌گرفته از Mastery Learning در Khan Academy) برای اتصال رابط کاربری توسط **Codex** است.

---

## ۱. سطوح ۵گانهٔ تسلط
| سطح | کد | برچسب فارسی | امتیاز |
| :-: | :--- | :--- | :-: |
| `0` | `not_started` | شروع‌نشده | `0` |
| `1` | `attempted` | تلاش‌شده | `25` |
| `2` | `familiar` | آشنا | `50` |
| `3` | `proficient` | مسلط | `80` |
| `4` | `mastered` | تسلط کامل | `100` |

قانون پیش‌نیاز: یک مهارت زمانی `unlocked: true` می‌شود که همهٔ پیش‌نیازهایش دست‌کم در سطح `familiar (2)` باشند.

---

## ۲. مسیرهای HTTP سرور مدرسه

| مسیر | متد | نقش مجاز | توضیح |
| :--- | :--- | :--- | :--- |
| `/api/school/mastery/graph` | `GET` | کاربر واردشده | دریافت درخت کامل فصل‌ها (`units`)، مهارت‌ها (`skills`)، پیش‌نیازها و جدول ۵ سطح تسلط |
| `/api/school/mastery/path?learner=` | `GET` | `student`, `parent`, `teacher` | نقشهٔ تسلط ۵گانه، `courseMasteryPercent` و مسیر پیشنهادی بعدی (`recommendedNext`) |
| `/api/school/mastery/diagnostic/start` | `POST` | `student` | شروع آزمون تشخیصی (`unitId` اختیاری) ← `201 {diagnosticId, items:[{idx,skillId,skillTitle,prompt}]}` (بدون پاسخ مرجع) |
| `/api/school/mastery/diagnostic/submit` | `POST` | `student` | تحویل `responses: [{idx, answer}]` ← ارزیابی قطعی، به‌روزرسانی تسلط، `gapsDetected` و `recommendedPath` (یکتا روی تکرار) |
| `/api/school/mastery/attempt` | `POST` | `student` | ثبت نتیجهٔ تمرین یا چالش فصل (`{skillId, correct, mode: "practice"|"unit-challenge"}`) برای ارتقا یا افت ملایم تسلط |

---

## ۳. ابزارهای هارنس (سرور مدرسه + Cloudflare Worker)
- `get_skill_mastery_path` (`student`, `parent`, `teacher`)
- `start_diagnostic_check` (`student`)
- `submit_diagnostic_check` (`student`)
