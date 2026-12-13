# قرارداد API جعبه ابزار آماده‌سازی کلاس معلم (اولویت ۳)

این سند قرارداد نهایی اولویت ۳ (الهام‌گرفته از Khanmigo Teacher Suite) برای اتصال رابط کاربری توسط **Codex** است. همهٔ مسیرها و ابزارها صرفاً در اختیار نقش `teacher` (روی کلاس‌ها و درس‌های منتشرشدهٔ خود معلم) هستند و برای دانش‌آموز و والد `403 forbidden` برمی‌گردانند.

---

## ۱. مسیرهای HTTP سرور مدرسه

| مسیر | متد | ورودی نمونه | خروجی کلیدی (`200 OK`) |
| :--- | :--- | :--- | :--- |
| `/api/school/teacher-prep/lesson-plan` | `POST` | `{"classId":1,"durationMinutes":45}` | `{release, title, goal, durationMinutes, materials, sections:[{phase,title,minutes,activity}], teacherNotes}` |
| `/api/school/teacher-prep/rubric` | `POST` | `{"classId":1,"maxScore":20}` | `{release, title, goal, maxScore, criteria:[{name,maxPoints,levels:[{score,label,descriptor}]}]}` |
| `/api/school/teacher-prep/exit-ticket` | `POST` | `{"classId":1,"count":2}` | `{release, title, estimatedMinutes:2, questions:[{idx,prompt,referenceAnswer,purpose}], quickCheckGuide}` |
| `/api/school/teacher-prep/smart-groups` | `POST` | `{"classId":1,"strategy":"heterogeneous","groupSize":3}` | `{classId, strategy, totalStudents, groups:[{groupNumber,avgMasteryPercent,focusFa,members}], summaryFa}` |

---

## ۲. ابزارهای هارنس (سرور مدرسه + Cloudflare Worker)
- `generate_lesson_plan` (`teacher`)
- `generate_rubric` (`teacher`)
- `generate_exit_ticket` (`teacher`)
- `group_students_smart` (`teacher`) — راهبرد `heterogeneous` (ناهم‌سطح / همیاری همسالان) یا `homogeneous` (هم‌سطح / ایستگاه‌های متمایز).

## ۳. عبارت‌های گفت‌وگویی بدون مصرف مدل (`/api/tutor/conversation`)
- «طرح درس همین درس را آماده کن» ← `generate_lesson_plan`
- «روبریک ارزیابی بساز» ← `generate_rubric`
- «آزمونک پایان کلاس بده» ← `generate_exit_ticket`
- «گروه‌بندی هوشمند کلاس را انجام بده» ← `group_students_smart`
