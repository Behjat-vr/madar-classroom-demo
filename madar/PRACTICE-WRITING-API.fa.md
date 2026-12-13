# قرارداد API ژنراتور پارامتریک تمرین و مربی نوشتن و استدلال

این سند قرارداد نهایی برای اتصال تمرین‌های بی‌نهایت پارامتریک و مربی نوشتن/استدلال (`Writing Coach`) توسط **Codex** است.

---

## ۱. مسیرهای HTTP سرور مدرسه

| مسیر | متد | نقش مجاز | توضیح |
| :--- | :--- | :--- | :--- |
| `/api/school/practice/generate` | `POST` | `student`, `teacher` | تولید تمرین پارامتریک با `{skillId, difficulty: 1..3, seed?}` + شیء تصویری `visual` (پاسخ مرجع فقط برای معلم) |
| `/api/school/practice/check` | `POST` | `student` | بررسی قطعی پاسخ `{skillId, difficulty, seed, answer}` ← `{correct, verdict, feedback}` (بدون افشای جواب در خطا) |
| `/api/school/writing/coach` | `POST` | `student` | مربی نوشتن `{mode, topic, draft, draftId?}` با ذخیرهٔ نسخه (`revision: 1, 2, ...`)، چک‌لیست استدلال و ۱ پرسش هدایت‌گر (فیلتر PII با `422`) |
| `/api/school/writing/history?learner=` | `GET` | `student`, `parent`, `teacher` | فهرست روند رشد پیش‌نویس‌های نوشتن با کنترل دقیق دامنهٔ نقش |

مهارت‌های پشتیبانی‌شده در ژنراتور پارامتریک:
`s1-place-value`، `s2-add-sub-mental`، `s3-equal-groups`، `s4-fair-sharing`، `s5-read-fraction`، `s6-compare-fraction`، `s7-add-fraction`، `s8-perimeter`.

حالت‌های مربی نوشتن:
`math-reasoning` (استدلال ریاضی)، `science-report` (گزارش آزمایش علوم)، `short-essay` (انشای کوتاه).

---

## ۲. ابزارهای هارنس (سرور مدرسه + Cloudflare Worker)
- `generate_parametric_practice` (`student`, `teacher`)
- `check_parametric_practice` (`student`)
- `coach_writing_draft` (`student`)
- `get_writing_history` (`student`, `parent`, `teacher`)
