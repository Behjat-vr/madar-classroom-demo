# قرارداد بک‌اند پیام‌رسان مدرسه SLVR (فاز ۱)

این سند قرارداد نهایی API پیام‌رسان مدرسه (سرور مدرسه روی Node.js + SQLite) برای اتصال رابط کاربری (`school-inbox.js`) توسط **Codex** است. پیام‌رسان مدرسه کاملاً از مسیر گفت‌وگوی استاد رضایی (`/api/tutor/conversation`) جدا است و هیچ پیام خانواده، معلم، گروه یا کانالی وارد تاریخچه یا درخواست مدل هوش مصنوعی نمی‌شود.

---

## ۱. احراز هویت و کنترل دسترسی
- همهٔ مسیرها از نشست معتبر `HttpOnly; SameSite=Strict` (`madar_session`) استفاده می‌کنند.
- همهٔ درخواست‌های `POST` ملزم به هدر `Origin` هم‌مبدأ و `Content-Type: application/json` هستند.
- شناسهٔ فرستنده، نام نمایشی، عضویت کلاس/خانواده و مجوز `canPost` **صرفاً از دادهٔ زندهٔ SQLite** در هر خواندن و نوشتن محاسبه می‌شوند؛ بنابراین پس از خروج از کلاس (`unenroll`) یا قطع ارتباط خانوادگی (`unlink-parent`)، دسترسی بلافاصله با `403 forbidden` قطع می‌شود.
- نسبت خانوادگی از جدول `family_relations` خوانده می‌شود و در صورت ثبت‌نشدن، به‌صورت خودکار عنوان **«والد»** نمایش داده می‌شود.

---

## ۲. مسیرها و نمونه‌های JSON

### الف) فهرست رشته‌های مجاز کاربر جاری
`GET /api/school/messenger/threads`

پاسخ (`200 OK`) — مرتب‌شده بر اساس `updatedAt` نزولی:
```json
{
  "threads": [
    {
      "id": "family:5:3",
      "kind": "family",
      "title": "مادر · مریم",
      "avatarUrl": null,
      "canPost": true,
      "lastMessage": {
        "id": 14,
        "threadId": "family:5:3",
        "senderId": 5,
        "senderName": "مریم",
        "text": "آفرین دخترم!",
        "createdAt": 1765320001200,
        "isMine": false
      },
      "updatedAt": 1765320001200,
      "unreadCount": 1
    },
    {
      "id": "channel:1",
      "kind": "channel",
      "title": "کانال کلاس سوم الف",
      "avatarUrl": null,
      "canPost": false,
      "lastMessage": null,
      "updatedAt": 0,
      "unreadCount": 0
    }
  ]
}
```
انواع `kind`: `family` (والد و فرزند متصل)، `teacher` (معلم و دانش‌آموز فعلی کلاس)، `group` (گروه کلاس — همهٔ اعضای فعلی می‌نویسند)، `channel` (کانال کلاس — فقط معلم مسئول کلاس و مدیر می‌نویسند).

### ب) دریافت تاریخچه و همگام‌سازی پیام‌ها
- تاریخچه (صفحه‌بندی به عقب): `GET /api/school/messenger/threads/:id/messages?before=<cursor>&limit=30`
- همگام‌سازی پیام‌های تازه (Polling): `GET /api/school/messenger/threads/:id/messages?after=<cursor>&limit=30`

> نکته: `:id` را با `encodeURIComponent(threadId)` در URL قرار دهید (مثلاً `family%3A5%3A3`). مقدار `limit` بین `1` تا `100` (پیش‌فرض `30`).

پاسخ (`200 OK`) — پیام‌ها همیشه به ترتیب زمانی صعودی (`oldest → newest`):
```json
{
  "messages": [
    {
      "id": 12,
      "threadId": "group:1",
      "senderId": 3,
      "senderName": "سارا",
      "text": "سلام بچه‌ها",
      "createdAt": 1765320000100,
      "isMine": true
    }
  ],
  "nextCursor": "1765320000100:12",
  "hasMore": true
}
```

### ج) ارسال پیام با یکتایی (Idempotency)
`POST /api/school/messenger/threads/:id/messages`

ورودی:
```json
{
  "text": "سلام، تمرین امروز تمام شد.",
  "clientMessageId": "msg-2026-001"
}
```
- `text`: متن سادهٔ غیرخالی ۱ تا ۱۰۰۰ نویسه (نویسه‌های کنترلی حذف می‌شوند).
- `clientMessageId`: رشتهٔ یکتای سمت کلاینت (`^[a-zA-Z0-9._-]{1,80}$`).
- پاسخ ایجاد تازه (`201 Created`): `{"message": {...}, "deduplicated": false}`
- پاسخ تکرار همان `clientMessageId` توسط همان کاربر در همان رشته (`200 OK`): `{"message": {...}, "deduplicated": true}` (دقیقاً همان پیام بدون ایجاد ردیف تکراری).

### د) ثبت نشانگر خواندن (فقط رو‌به‌جلو)
`POST /api/school/messenger/threads/:id/read`

ورودی:
```json
{
  "lastReadMessageId": 14
}
```
پاسخ (`200 OK`):
```json
{
  "ok": true,
  "threadId": "family:5:3",
  "lastReadMessageId": 14,
  "unreadCount": 0
}
```
نشانگر `lastReadMessageId` با `MAX(current, incoming)` فقط رو به جلو حرکت می‌کند و پیام‌های خود فرستنده هیچ‌گاه در `unreadCount` او شمرده نمی‌شوند.

---

## ۳. قرارداد Cursor و بازیابی پس از قطع ارتباط
1. **قالب Cursor:** رشتهٔ `"<createdAt>:<id>"` (مثلاً `"1765320000100:12"`). چون جفت `(created_at, id)` یکتا و ایندکس‌شده است، حتی وقتی چند پیام در یک میلی‌ثانیهٔ یکسان ثبت شوند ترتیب کاملاً پایدار می‌ماند.
2. **صفحه‌بندی تاریخچه به عقب:** در اولین باز کردن رشته، بدون `before` درخواست بزنید. تا وقتی `hasMore === true` است، مقدار `nextCursor` را به‌عنوان `before=` در درخواست بعدی بفرستید.
3. **Polling هنگام باز بودن رشته:** از آخرین پیام نمایش‌داده‌شده در صفحه (`lastMsg`) نشانگر `after=${lastMsg.createdAt}:${lastMsg.id}` بسازید و هر چند ثانیه درخواست بزنید؛ اگر `hasMore === true` بود بلافاصله با `nextCursor` ادامه دهید تا به انتها برسید.
4. **بازیابی پس از قطع ارتباط (Reconnect):**
   - پیام‌های در صف ارسال را با **همان `clientMessageId` قبلی** دوباره به `POST /messages` بفرستید (سرور از ایجاد تکراری جلوگیری می‌کند).
   - برای دریافت پیام‌های ازدست‌رفته، `GET /messages?after=<آخرین_cursor_موجود>` را صدا بزنید و سپس `GET /threads` را برای به‌روزرسانی شمار `unreadCount` سایر رشته‌ها فراخوانی کنید.

---

## ۴. جدول کدهای خطا (`{"error": "..."}`)

| وضعیت HTTP | کد خطا | توضیح |
| :-: | :--- | :--- |
| `401` | `session` | نشست نامعتبر یا منقضی شده است |
| `403` | `origin` | درخواست `POST` غیرهم‌مبدأ یا بدون `application/json` |
| `403` | `forbidden` | رشته خارج از دسترسی کاربر است یا عضویت/ارتباط لغو شده |
| `403` | `read-only` | کاربر اجازهٔ نوشتن در این رشته (مثلاً کانال کلاس) را ندارد |
| `400` | `invalid-cursor` | قالب `before` یا `after` نامعتبر است |
| `422` | `invalid-text` | متن خالی یا بیش از ۱۰۰۰ نویسه |
| `422` | `invalid-client-id` | شناسهٔ `clientMessageId` نامعتبر است |
| `429` | `rate` | بیش از ۳۰ پیام در دقیقه برای هر کاربر |

---

## ۵. قابلیت‌های فاز ۲ (پیاده‌سازی‌شده در `feat/school-messenger-phase2`)

- **پاسخ به پیام مشخص:** ارسال `replyToMessageId` اختیاری در `POST /api/school/messenger/threads/:id/messages` (باید به همان رشته تعلق داشته باشد؛ وگرنه `400 invalid-reply`).
- **پیوست فایل/تصویر امن:** ارسال `attachment: {filename, mime, dataBase64}` در `POST .../messages` (فقط `image/png`, `image/jpeg`, `image/webp`, `application/pdf`، حداکثر ۲۵۶ کیلوبایت، با بررسی `magic bytes` — بدون SVG/HTML). دانلود از `GET /api/school/messenger/attachments/:attachmentId` با بررسی مجدد نشست و عضویت زنده در رشته (`X-Content-Type-Options: nosniff`).
- **ویرایش و حذف نرم با تاریخچه:**
  - `POST /api/school/messenger/threads/:id/messages/:msgId/edit` با `{"text":"..."}` (فقط فرستندهٔ اصلی؛ ذخیرهٔ متن قبلی در `messenger_edits`؛ خطای `409 deleted` روی پیام حذف‌شده).
  - `POST /api/school/messenger/threads/:id/messages/:msgId/delete` (فرستندهٔ اصلی، مدیر یا معلم مسئول گروه/کانال کلاس).
- **اعلان لحظه‌ای (SSE):** `GET /api/school/messenger/events` (`text/event-stream`)؛ رویدادهای `message`, `edit`, `delete`, `call` را فقط به کاربران مجاز فعلی همان رشته تحویل می‌دهد.
- **تماس انسانی تحت نظارت:** `POST /api/school/messenger/threads/:id/call` با `{"action":"start"|"accept"|"end","callId?":"..."}` فقط در رشته‌های `family` و `teacher` (ممنوع در `channel` با `403`) همراه با ثبت سوابق در `messenger_calls`.
