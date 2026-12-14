# قرارداد API و ابزارهای دنیای یادگیری (Prodigy + AI — استاد رضایی)

این سند قرارداد کامل بک‌اند برای رابط کاربری دنیای بازی و نبرد ریاضی «استاد رضایی» (الهام‌گرفته از Prodigy + معلم سقراطی AI) را جهت اتصال توسط Codex مشخص می‌کند.

## اصول طراحی امنیتی و تربیتی
1. **بدون پرداخت پول واقعی (Zero Pay-to-Win):** فروشگاه تزئینی صرفاً با «ستاره»هایی کار می‌کند که دانش‌آموز از حل مسائل ریاضی به دست می‌آورد.
2. **بدون تنبیه و باخت (Non-Punitive Shields):** سپر دانش‌آموز در خطا هرگز کمتر از `1` نمی‌شود و هر خطا به‌جای «باخت»، یک راهنمایی سقراطی از استاد رضایی برمی‌گرداند.
3. **عدم افشای پاسخ مرجع:** فیلد `answer` هرگز در پاسخ‌های `GET /api/school/world/state` یا `POST /api/school/world/quest/*` ارسال نمی‌شود.
4. **احراز هویت و CSRF:** تمام مسیرهای زیر از کوکی HttpOnly نشست مدرسه (`madar_session`) استفاده می‌کنند و درخواست‌های `POST` باید هدر `Origin` هم‌مبدأ و `Content-Type: application/json` داشته باشند.

---

## ۱. مسیرهای HTTP سرور مدرسه

### `GET /api/school/world/state`
- **نقش‌های مجاز:** `student` (خودش)، `parent` (فرزند متصل؛ در صورت داشتن بیش از ۱ فرزند پارامتر `?learner=<id>` لازم است)، `teacher` (با `?learner=<id>` برای دانش‌آموزان کلاس خودش).
- **پاسخ `200 OK`:**
```json
{
  "profile": {
    "learner": "5",
    "avatarId": "explorer-blue",
    "companionName": "ژلی",
    "xp": 60,
    "level": 1,
    "nextLevelXp": 100,
    "stars": 15,
    "zoneId": "z1-number-valley",
    "unlockedItems": ["badge-starter", "badge-number-valley"]
  },
  "zones": [
    {
      "id": "z1-number-valley",
      "title": "درهٔ اعداد",
      "bossName": "نگهبان چرتکه",
      "requiredLevel": 1,
      "unlocked": true,
      "victories": 1,
      "rewardBadge": "badge-number-valley"
    }
  ],
  "shop": [
    {"id": "hat-wizard", "title": "کلاه جادوگر اعداد", "costStars": 10, "slot": "hat", "owned": false}
  ],
  "activeQuest": null
}
```
- **خطاها:** `401 unauthorized`, `403 forbidden`, `400 invalid`.

### `POST /api/school/world/avatar`
- **نقش مجاز:** `student`
- **ورودی:** `{ "avatarId": "scientist-teal", "companionName": "فندق" }`
  - آواتارهای مجاز: `explorer-blue`, `explorer-gold`, `scientist-teal`, `astronaut-violet`, `artist-coral`
- **پاسخ `200 OK`:** آبجکت به‌روزشدهٔ `profile` (`{ "learner", "avatarId", "companionName", "xp", "level", "stars", "currentZone", "unlockedItems" }`)
- **خطاها:** `400 invalid`, `403 forbidden`, `422 personal-info` (اگر در نام همراه شماره/ایمیل/لینک باشد).

### `POST /api/school/world/quest/start`
- **نقش مجاز:** `student`
- **ورودی:** `{ "zoneId": "z1-number-valley", "classId": "1" }` (هر دو اختیاری؛ پیش‌فرض `z1-number-valley`)
- **رفتار:** اگر دانش‌آموز نبرد فعال (`active`) داشته باشد، همان را با `resumed: true` برمی‌گرداند (Idempotent). اگر سطح دانش‌آموز کمتر از `requiredLevel` منطقه باشد، `403 zone-locked` می‌دهد.
- **پاسخ `200 OK`:**
```json
{
  "resumed": false,
  "quest": {
    "questId": "qst_...",
    "zoneId": "z1-number-valley",
    "encounterName": "نگهبان چرتکه",
    "skillId": "s2-add-sub",
    "difficulty": 1,
    "prompt": "طلسم جمع را بزن: حاصل ۱۴ + ۸ چند می‌شود؟",
    "visual": {"type": "number-line", "start": 14, "delta": 8},
    "bossHp": 3,
    "maxBossHp": 3,
    "playerShields": 3,
    "status": "active",
    "attempts": 0,
    "scaffoldsUsed": 0
  }
}
```
- **خطاها:** `403 forbidden`, `403 zone-locked`, `404 zone-not-found`.

### `POST /api/school/world/quest/cast`
- **نقش مجاز:** `student`
- **ورودی:** `{ "questId": "qst_...", "answer": "۲۲" }` (ارقام فارسی و انگلیسی و فاصلهٔ اضافه نرمال می‌شوند).
- **پاسخ `200 OK` (ضربهٔ موفق قبل از پیروزی):**
  - `hit: true`, `victory: false`, `battleMessageFa`, و `quest` با `bossHp` کاهش‌یافته و چالش تازه (`prompt` و `visual`).
- **پاسخ `200 OK` (ضربهٔ نهایی / پیروزی):**
  - `hit: true`, `victory: true`, `celebrationFa`, `rewards: { xp: 60, stars: 15, badge: "badge-number-valley", leveledUp: false, newLevel: 1 }`, و `quest` با `status: "victory"`.
- **پاسخ `200 OK` (پاسخ نادرست — بدون تنبیه):**
  - `hit: false`, `victory: false`, `tutorHint: "استاد رضایی: ..."`, و `playerShields` حداقل `1` باقی می‌ماند.
- **خطاها:** `400 invalid`, `403 forbidden`, `404 missing`, `409 quest-closed`, `422 personal-info`.

### `POST /api/school/world/quest/hint`
- **نقش مجاز:** `student`
- **ورودی:** `{ "questId": "qst_..." }`
- **پاسخ `200 OK`:** `{ "questId": "...", "scaffoldsUsed": 1, "hint": "استاد رضایی: ...", "shieldPenalty": false }`
- **خطاها:** `403 forbidden`, `404 quest-not-found`, `409 quest-already-finished`.

### `POST /api/school/world/shop/unlock`
- **نقش مجاز:** `student`
- **ورودی:** `{ "itemId": "hat-wizard" }`
- **پاسخ `200 OK`:** `{ "unlocked": true, "deduplicated": false, "item": {...}, "starsRemaining": 5 }`
- **خطاها:** `403 forbidden`, `404 missing`, `409 insufficient-stars`.

---

## ۲. طرح‌های `visual` برای کامپوننت‌های تعاملی UI
هر چالش نبرد یک آبجکت `visual` برمی‌گرداند تا Codex بتواند شکلک/ویجت بصری تعاملی آن را رسم کند:
- `{"type": "place-value", "number": 347, "highlight": "دهگان"}` — کارت ارزش مکانی (صدگان/دهگان/یکان)
- `{"type": "number-line", "start": 14, "delta": 8}` — محور اعداد با پرش
- `{"type": "array-grid", "rows": 3, "cols": 4}` — آرایهٔ ستاره‌ها (ضرب)
- `{"type": "equal-share", "total": 12, "groups": 3}` — تقسیم گوهر بین دوستان
- `{"type": "fraction-bar", "total": 5, "lit": 2}` — نوار کسر رنگ‌آمیزی‌شده
- `{"type": "fraction-compare", "denom": 6, "left": 2, "right": 5}` — مقایسهٔ دو نوار کسر
- `{"type": "fraction-add", "denom": 6, "a": 2, "b": 3}` — جمع دو نوار کسر هم‌مخرج
- `{"type": "polygon", "shape": "rectangle", "width": 5, "height": 3}` — دروازهٔ مستطیلی با اندازهٔ اضلاع

---

## ۳. ابزارهای ایجنت و پشتیبانی Cloudflare Worker
سه ابزار زیر هم در سرور مدرسه (`/api/school/agent-tools`) و هم در Cloudflare Worker Durable Object (`action: "call-tool"`) فعال هستند:
- `get_quest_world_state` (`student`, `parent`, `teacher`)
- `start_quest_encounter` (`student`)
- `cast_quest_spell` (`student`)

عبارت‌های گفت‌وگویی دانش‌آموز مثل «نقشه دنیای بازی» و «بریم نبرد ریاضی» نیز مستقیماً بدون مصرف سهمیهٔ LLM به این ابزارها متصل می‌شوند.
