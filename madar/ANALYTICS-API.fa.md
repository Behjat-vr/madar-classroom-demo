# قرارداد API تحلیل یادگیری، `Time-on-Task`، نمای ۷ روزه کلاس و داشبورد مدیر

این سند قرارداد نهایی اولویت ۱ (الهام‌گرفته از Khan Academy / Khanmigo) برای اتصال رابط کاربری توسط **Codex** است.

---

## ۱. مسیرهای HTTP سرور مدرسه

| مسیر | متد | نقش مجاز | توضیح |
| :--- | :--- | :--- | :--- |
| `/api/school/analytics/time` | `POST` | `student` | ثبت یک بازهٔ مطالعهٔ واقعی (`1..3600` ثانیه) با یکتایی `sessionId` |
| `/api/school/analytics/goal` | `POST` | `student`, `teacher` | تنظیم هدف مطالعهٔ هفتگی (`10..600` دقیقه، پیش‌فرض ۳۰ دقیقه) |
| `/api/school/analytics/student?learner=&days=7` | `GET` | `student`, `parent`, `teacher` | آمار زمان مطالعه، نمودار روزانه، درصد تحقق هدف هفتگی و استریک غیرتنبیهی (با ۱ روز استراحت مجاز) |
| `/api/school/analytics/class-snapshot?classId=&days=7` | `GET` | `teacher`, `admin` | نمای ۷ روزهٔ کلاس (`overview`, `dailyTrend`, `learners`, `celebrations`, `needsIntervention`, `summaryFa`) |
| `/api/school/analytics/school?days=7` | `GET` | `admin` | داشبورد تحلیلی کل مدرسه (`schoolOverview`, `classes`, `dailyActivity`, `alerts`) |

### نمونهٔ ثبت زمان مطالعه (`POST /api/school/analytics/time`)
ورودی:
```json
{
  "classId": 1,
  "activity": "practice",
  "durationSec": 600,
  "release": 1,
  "sessionId": "tab-2026-001"
}
```
پاسخ (`201` جدید / `200` تکراری):
```json
{
  "sessionId": "tab-2026-001",
  "recorded": true,
  "deduplicated": false,
  "classId": "1",
  "activity": "practice",
  "durationSec": 600,
  "todayMinutes": 10,
  "weekMinutes": 20,
  "weeklyGoalMinutes": 30,
  "goalProgressPercent": 67
}
```

### نمونهٔ نمای ۷ روزه کلاس (`GET /api/school/analytics/class-snapshot?classId=1&days=7`)
```json
{
  "classId": "1",
  "windowDays": 7,
  "overview": {
    "totalLearners": 2,
    "activeLearners": 1,
    "totalMinutes": 20,
    "avgMinutesPerLearner": 10,
    "totalAnswers": 1,
    "masteryAveragePercent": 100,
    "pendingReviewCount": 0,
    "openEscalationsCount": 0
  },
  "dailyTrend": [{ "date": "2026-12-13", "minutes": 20, "answers": 1 }],
  "learners": [{ "learner": "3", "name": "سارا", "minutes": 20, "weeklyGoalMinutes": 30, "goalMet": false, "answers": 1, "masteryPercent": 100, "status": "excelling" }],
  "celebrations": [{ "learner": "3", "name": "سارا", "minutes": 20, "masteryPercent": 100 }],
  "needsIntervention": [{ "learner": "4", "name": "آرش", "minutes": 0, "masteryPercent": null, "openEscalations": 0 }],
  "summaryFa": "در 7 روز اخیر: 1 از 2 دانش‌آموز فعال، مجموع 20 دقیقه مطالعه..."
}
```

---

## ۲. ابزارهای هارنس (سازگار با سرور مدرسه و Cloudflare Worker)
- `log_learning_time` (`student`)
- `get_learning_stats` (`student`, `parent`, `teacher`)
- `get_class_snapshot` (`teacher`)

## ۳. کدهای خطا (`{"error":"..."}`)
- `401 session` (نیاز به ورود)
- `403 forbidden` (خارج از دامنهٔ کلاس/فرزند یا نقش غیرمجاز)
- `400 invalid` (مدت خارج از `1..3600` ثانیه، هدف خارج از `10..600` دقیقه یا بازهٔ `days` خارج از `1..30`)
