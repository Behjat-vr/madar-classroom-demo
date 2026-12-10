"use strict";
const fs = require("node:fs");
const path = require("node:path");
const {randomUUID} = require("node:crypto");

const allowedAttachmentMimes = new Set(["image/png", "image/jpeg", "image/webp", "application/pdf"]);
const maxAttachmentBytes = 256 * 1024;

function need(ok, code = "invalid", status = 400) {
  if (!ok) throw Object.assign(new Error(code), {status});
}

function parseCursor(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  need(typeof raw === "string" && /^\d{1,16}:\d{1,16}$/.test(raw), "invalid-cursor", 400);
  const [ts, id] = raw.split(":").map(Number);
  need(Number.isSafeInteger(ts) && ts >= 0 && Number.isSafeInteger(id) && id > 0, "invalid-cursor", 400);
  return {ts, id};
}

function formatCursor(row) {
  return row ? `${row.createdAt}:${row.id}` : null;
}

function validMessageText(raw) {
  need(typeof raw === "string", "invalid-text", 422);
  const clean = raw.normalize("NFKC").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  need(clean.length >= 1 && clean.length <= 1000, "invalid-text", 422);
  return clean;
}

function validClientMessageId(raw) {
  need(typeof raw === "string", "invalid-client-id", 422);
  const clean = raw.trim();
  need(/^[a-zA-Z0-9._-]{1,80}$/.test(clean), "invalid-client-id", 422);
  return clean;
}

function matchesMagicBytes(buf, mime) {
  if (mime === "image/png") {
    return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47;
  }
  if (mime === "image/jpeg") {
    return buf.length >= 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
  }
  if (mime === "image/webp") {
    return buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP";
  }
  if (mime === "application/pdf") {
    return buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  return false;
}

function sanitizeFilename(raw) {
  const base = typeof raw === "string" ? path.basename(raw.trim()) : "file";
  const clean = base.replace(/[^\w.\u0600-\u06FF-]/g, "_").slice(0, 80);
  return clean || "file";
}

function validateAttachment(raw) {
  if (raw === undefined || raw === null) return null;
  need(typeof raw === "object" && !Array.isArray(raw), "invalid-attachment", 422);
  need(typeof raw.mime === "string" && allowedAttachmentMimes.has(raw.mime), "invalid-attachment", 422);
  need(typeof raw.dataBase64 === "string" && raw.dataBase64.length > 0 && raw.dataBase64.length <= 360_000, "invalid-attachment", 422);
  const buf = Buffer.from(raw.dataBase64, "base64");
  need(buf.length > 0 && buf.length <= maxAttachmentBytes, "invalid-attachment", 422);
  need(matchesMagicBytes(buf, raw.mime), "invalid-attachment", 422);
  return {filename: sanitizeFilename(raw.filename), mime: raw.mime, buffer: buf, size: buf.length};
}

function createMessenger(db, {stateDir} = {}) {
  const filesDir = stateDir ? path.join(stateDir, "messenger-files") : null;
  if (filesDir) fs.mkdirSync(filesDir, {recursive: true});

  // Repeatable, idempotent schema migration on school.sqlite (Phase 1 + Phase 2)
  db.exec(`
    CREATE TABLE IF NOT EXISTS family_relations (
      parent_id INTEGER NOT NULL REFERENCES users(id),
      student_id INTEGER NOT NULL REFERENCES users(id),
      relation TEXT NOT NULL,
      PRIMARY KEY(parent_id, student_id)
    );
    CREATE TABLE IF NOT EXISTS messenger_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      thread_id TEXT NOT NULL,
      sender_id INTEGER NOT NULL REFERENCES users(id),
      sender_name TEXT NOT NULL,
      client_message_id TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(thread_id, sender_id, client_message_id)
    );
    CREATE INDEX IF NOT EXISTS messenger_thread_order ON messenger_messages(thread_id, created_at, id);
    CREATE INDEX IF NOT EXISTS messenger_thread_id_seq ON messenger_messages(thread_id, id);
    CREATE TABLE IF NOT EXISTS messenger_reads (
      thread_id TEXT NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id),
      last_read_message_id INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(thread_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS messenger_replies (
      message_id INTEGER PRIMARY KEY REFERENCES messenger_messages(id),
      reply_to_id INTEGER NOT NULL REFERENCES messenger_messages(id)
    );
    CREATE TABLE IF NOT EXISTS messenger_edits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id INTEGER NOT NULL REFERENCES messenger_messages(id),
      previous_text TEXT NOT NULL,
      edited_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS messenger_edits_msg ON messenger_edits(message_id, edited_at);
    CREATE TABLE IF NOT EXISTS messenger_deletions (
      message_id INTEGER PRIMARY KEY REFERENCES messenger_messages(id),
      deleted_by INTEGER NOT NULL REFERENCES users(id),
      deleted_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messenger_attachments (
      id TEXT PRIMARY KEY,
      message_id INTEGER NOT NULL UNIQUE REFERENCES messenger_messages(id),
      thread_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      storage_name TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messenger_calls (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      initiator_id INTEGER NOT NULL REFERENCES users(id),
      status TEXT NOT NULL CHECK(status IN ('ringing','active','ended')),
      started_at INTEGER NOT NULL,
      ended_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS messenger_calls_thread ON messenger_calls(thread_id, started_at);
  `);

  const sql = query => db.prepare(query);
  const listeners = new Set();

  function listAllowedThreads(user) {
    const out = new Map();
    const put = entry => { if (!out.has(entry.id)) out.set(entry.id, entry); };

    if (user.role === "student") {
      const parents = sql(`
        SELECT u.id, u.name, fr.relation
        FROM family f
        JOIN users u ON u.id = f.parent_id
        LEFT JOIN family_relations fr ON fr.parent_id = f.parent_id AND fr.student_id = f.student_id
        WHERE f.student_id = ? AND u.active = 1 AND u.role = 'parent'
        ORDER BY u.id
      `).all(user.id);
      for (const p of parents) {
        const rel = p.relation && p.relation.trim() ? p.relation.trim() : "والد";
        put({id: `family:${p.id}:${user.id}`, kind: "family", title: `${rel} · ${p.name}`, avatarUrl: null, canPost: true});
      }

      const classes = sql(`
        SELECT c.id, c.name, c.teacher_id AS teacherId, t.name AS teacherName, t.active AS teacherActive
        FROM enrollment e
        JOIN classes c ON c.id = e.class_id
        JOIN users t ON t.id = c.teacher_id
        WHERE e.student_id = ?
        ORDER BY c.id
      `).all(user.id);
      for (const c of classes) {
        if (c.teacherActive === 1) {
          put({id: `teacher:${c.teacherId}:${user.id}`, kind: "teacher", title: `معلم · ${c.teacherName}`, avatarUrl: null, canPost: true});
        }
        put({id: `group:${c.id}`, kind: "group", title: `گروه کلاس ${c.name}`, avatarUrl: null, canPost: true});
        put({id: `channel:${c.id}`, kind: "channel", title: `کانال کلاس ${c.name}`, avatarUrl: null, canPost: false});
      }
    } else if (user.role === "parent") {
      const children = sql(`
        SELECT u.id, u.name
        FROM family f
        JOIN users u ON u.id = f.student_id
        WHERE f.parent_id = ? AND u.active = 1 AND u.role = 'student'
        ORDER BY u.id
      `).all(user.id);
      for (const ch of children) {
        put({id: `family:${user.id}:${ch.id}`, kind: "family", title: ch.name, avatarUrl: null, canPost: true});
      }
      const channels = sql(`
        SELECT DISTINCT c.id, c.name
        FROM family f
        JOIN users s ON s.id = f.student_id AND s.active = 1 AND s.role = 'student'
        JOIN enrollment e ON e.student_id = s.id
        JOIN classes c ON c.id = e.class_id
        WHERE f.parent_id = ?
        ORDER BY c.id
      `).all(user.id);
      for (const c of channels) {
        put({id: `channel:${c.id}`, kind: "channel", title: `کانال کلاس ${c.name}`, avatarUrl: null, canPost: false});
      }
    } else if (user.role === "teacher") {
      const classes = sql("SELECT id, name FROM classes WHERE teacher_id = ? ORDER BY id").all(user.id);
      for (const c of classes) {
        put({id: `group:${c.id}`, kind: "group", title: `گروه کلاس ${c.name}`, avatarUrl: null, canPost: true});
        put({id: `channel:${c.id}`, kind: "channel", title: `کانال کلاس ${c.name}`, avatarUrl: null, canPost: true});
      }
      const students = sql(`
        SELECT DISTINCT u.id, u.name
        FROM classes c
        JOIN enrollment e ON e.class_id = c.id
        JOIN users u ON u.id = e.student_id
        WHERE c.teacher_id = ? AND u.active = 1 AND u.role = 'student'
        ORDER BY u.id
      `).all(user.id);
      for (const s of students) {
        put({id: `teacher:${user.id}:${s.id}`, kind: "teacher", title: `دانش‌آموز · ${s.name}`, avatarUrl: null, canPost: true});
      }
    } else if (user.role === "admin") {
      const classes = sql("SELECT id, name FROM classes ORDER BY id").all();
      for (const c of classes) {
        put({id: `group:${c.id}`, kind: "group", title: `گروه کلاس ${c.name}`, avatarUrl: null, canPost: true});
        put({id: `channel:${c.id}`, kind: "channel", title: `کانال کلاس ${c.name}`, avatarUrl: null, canPost: true});
      }
    }
    return [...out.values()];
  }

  function resolveAuthorizedThread(user, threadId) {
    need(typeof threadId === "string" && /^[a-z]+:\d+(?::\d+)?$/.test(threadId), "forbidden", 403);
    const allowed = listAllowedThreads(user).find(t => t.id === threadId);
    need(allowed, "forbidden", 403);
    return allowed;
  }

  function emitEvent(threadId, eventType, payload) {
    for (const sub of listeners) {
      try {
        const freshUser = sql("SELECT id, username, name, role FROM users WHERE id = ? AND active = 1").get(sub.userId);
        if (!freshUser) continue;
        if (!listAllowedThreads(freshUser).some(t => t.id === threadId)) continue;
        const personalized = eventType === "message" || eventType === "edit"
          ? {...payload, isMine: payload.senderId === freshUser.id}
          : payload;
        sub.send(eventType, personalized);
      } catch { /* Never let one broken SSE subscriber block others. */ }
    }
  }

  function subscribeEvents(user, send) {
    const sub = {userId: user.id, send};
    listeners.add(sub);
    return () => { listeners.delete(sub); };
  }

  function formatMessage(row, viewerId) {
    const deleted = Boolean(sql("SELECT 1 FROM messenger_deletions WHERE message_id = ?").get(row.id));
    const editRow = sql("SELECT COUNT(*) AS count, MAX(edited_at) AS lastEditedAt FROM messenger_edits WHERE message_id = ?").get(row.id);
    const replyRow = sql(`
      SELECT r.reply_to_id AS id, m.sender_name AS senderName, m.text,
             (SELECT 1 FROM messenger_deletions d WHERE d.message_id = m.id) AS isDeleted
      FROM messenger_replies r
      JOIN messenger_messages m ON m.id = r.reply_to_id
      WHERE r.message_id = ?
    `).get(row.id);
    const attRow = deleted ? null : sql(
      "SELECT id, filename, mime, size FROM messenger_attachments WHERE message_id = ?"
    ).get(row.id);

    return {
      id: row.id,
      threadId: row.thread_id,
      senderId: row.sender_id,
      senderName: row.sender_name,
      text: deleted ? "" : row.text,
      createdAt: row.created_at,
      isMine: row.sender_id === viewerId,
      edited: Number(editRow?.count || 0) > 0,
      deleted,
      replyTo: replyRow ? {
        id: replyRow.id,
        senderName: replyRow.senderName,
        text: replyRow.isDeleted ? "پیام حذف شده است." : String(replyRow.text).slice(0, 120)
      } : null,
      attachment: attRow ? {
        id: attRow.id,
        filename: attRow.filename,
        mime: attRow.mime,
        size: attRow.size,
        url: `/api/school/messenger/attachments/${encodeURIComponent(attRow.id)}`
      } : null
    };
  }

  function listThreads(user) {
    const allowed = listAllowedThreads(user);
    const enriched = allowed.map(t => {
      const last = sql(
        "SELECT id, thread_id, sender_id, sender_name, text, created_at FROM messenger_messages WHERE thread_id = ? ORDER BY created_at DESC, id DESC LIMIT 1"
      ).get(t.id);
      const readRow = sql(
        "SELECT last_read_message_id FROM messenger_reads WHERE thread_id = ? AND user_id = ?"
      ).get(t.id, user.id);
      const lastReadId = readRow ? readRow.last_read_message_id : 0;
      const unread = sql(
        "SELECT COUNT(*) AS count FROM messenger_messages WHERE thread_id = ? AND id > ? AND sender_id != ?"
      ).get(t.id, lastReadId, user.id).count;
      return {
        id: t.id,
        kind: t.kind,
        title: t.title,
        avatarUrl: t.avatarUrl,
        canPost: t.canPost,
        lastMessage: last ? formatMessage(last, user.id) : null,
        updatedAt: last ? last.created_at : 0,
        unreadCount: Number(unread)
      };
    });
    enriched.sort((a, b) => (b.updatedAt - a.updatedAt) || a.id.localeCompare(b.id));
    return {threads: enriched};
  }

  function getMessages(user, threadId, {before, after, limit} = {}) {
    resolveAuthorizedThread(user, threadId);
    need(!(before && after), "invalid", 400);
    const beforeCur = parseCursor(before);
    const afterCur = parseCursor(after);
    let pageLimit = 30;
    if (limit !== null && limit !== undefined && limit !== "") {
      const parsed = Number(limit);
      need(Number.isInteger(parsed) && parsed >= 1 && parsed <= 100, "invalid", 400);
      pageLimit = parsed;
    }

    if (afterCur) {
      const rows = sql(`
        SELECT id, thread_id, sender_id, sender_name, text, created_at
        FROM messenger_messages
        WHERE thread_id = ? AND (created_at > ? OR (created_at = ? AND id > ?))
        ORDER BY created_at ASC, id ASC
        LIMIT ?
      `).all(threadId, afterCur.ts, afterCur.ts, afterCur.id, pageLimit + 1);
      const hasMore = rows.length > pageLimit;
      const slice = hasMore ? rows.slice(0, pageLimit) : rows;
      const messages = slice.map(r => formatMessage(r, user.id));
      return {
        messages,
        nextCursor: messages.length ? formatCursor(messages[messages.length - 1]) : null,
        hasMore
      };
    }

    const rows = beforeCur
      ? sql(`
          SELECT id, thread_id, sender_id, sender_name, text, created_at
          FROM messenger_messages
          WHERE thread_id = ? AND (created_at < ? OR (created_at = ? AND id < ?))
          ORDER BY created_at DESC, id DESC
          LIMIT ?
        `).all(threadId, beforeCur.ts, beforeCur.ts, beforeCur.id, pageLimit + 1)
      : sql(`
          SELECT id, thread_id, sender_id, sender_name, text, created_at
          FROM messenger_messages
          WHERE thread_id = ?
          ORDER BY created_at DESC, id DESC
          LIMIT ?
        `).all(threadId, pageLimit + 1);

    const hasMore = rows.length > pageLimit;
    const slice = (hasMore ? rows.slice(0, pageLimit) : rows).reverse();
    const messages = slice.map(r => formatMessage(r, user.id));
    return {
      messages,
      nextCursor: hasMore && messages.length ? formatCursor(messages[0]) : null,
      hasMore
    };
  }

  function postMessage(user, threadId, body) {
    const thread = resolveAuthorizedThread(user, threadId);
    need(thread.canPost, "read-only", 403);
    const text = validMessageText(body?.text);
    const clientMessageId = validClientMessageId(body?.clientMessageId);
    const replyToId = body?.replyToMessageId !== undefined && body?.replyToMessageId !== null ? Number(body.replyToMessageId) : null;
    if (replyToId !== null) {
      need(Number.isSafeInteger(replyToId) && replyToId > 0, "invalid-reply", 400);
      const target = sql("SELECT id FROM messenger_messages WHERE id = ? AND thread_id = ?").get(replyToId, threadId);
      need(target, "invalid-reply", 400);
    }
    const attachment = validateAttachment(body?.attachment);
    if (attachment) need(Boolean(filesDir), "attachments-unavailable", 503);

    const now = Date.now();
    let created = false;
    let row = null;
    let savedStoragePath = null;

    db.exec("BEGIN IMMEDIATE");
    try {
      const inserted = sql(`
        INSERT OR IGNORE INTO messenger_messages(thread_id, sender_id, sender_name, client_message_id, text, created_at)
        VALUES(?, ?, ?, ?, ?, ?)
      `).run(threadId, user.id, user.name, clientMessageId, text, now);
      created = inserted.changes === 1;

      row = sql(`
        SELECT id, thread_id, sender_id, sender_name, text, created_at
        FROM messenger_messages
        WHERE thread_id = ? AND sender_id = ? AND client_message_id = ?
      `).get(threadId, user.id, clientMessageId);
      need(row, "invalid", 500);

      if (created && replyToId !== null) {
        sql("INSERT OR IGNORE INTO messenger_replies(message_id, reply_to_id) VALUES(?, ?)").run(row.id, replyToId);
      }
      if (created && attachment) {
        const attId = "att-" + randomUUID();
        const storageName = attId + ".bin";
        savedStoragePath = path.join(filesDir, storageName);
        fs.writeFileSync(savedStoragePath, attachment.buffer, {mode: 0o600});
        sql(`
          INSERT INTO messenger_attachments(id, message_id, thread_id, filename, mime, size, storage_name, created_at)
          VALUES(?, ?, ?, ?, ?, ?, ?, ?)
        `).run(attId, row.id, threadId, attachment.filename, attachment.mime, attachment.size, storageName, now);
      }

      sql(`
        INSERT INTO messenger_reads(thread_id, user_id, last_read_message_id, updated_at)
        VALUES(?, ?, ?, ?)
        ON CONFLICT(thread_id, user_id) DO UPDATE SET
          last_read_message_id = MAX(messenger_reads.last_read_message_id, excluded.last_read_message_id),
          updated_at = excluded.updated_at
      `).run(threadId, user.id, row.id, now);

      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      if (savedStoragePath) fs.rmSync(savedStoragePath, {force: true});
      throw error;
    }

    const formatted = formatMessage(row, user.id);
    if (created) emitEvent(threadId, "message", formatted);
    return {created, message: formatted};
  }

  function editMessage(user, threadId, msgId, body) {
    const thread = resolveAuthorizedThread(user, threadId);
    need(thread.canPost, "read-only", 403);
    need(Number.isSafeInteger(msgId) && msgId > 0, "invalid", 400);
    const nextText = validMessageText(body?.text);
    const now = Date.now();

    db.exec("BEGIN IMMEDIATE");
    let row;
    try {
      row = sql("SELECT id, thread_id, sender_id, sender_name, text, created_at FROM messenger_messages WHERE id = ? AND thread_id = ?").get(msgId, threadId);
      need(row, "missing", 404);
      need(row.sender_id === user.id, "forbidden", 403);
      need(!sql("SELECT 1 FROM messenger_deletions WHERE message_id = ?").get(msgId), "deleted", 409);
      sql("INSERT INTO messenger_edits(message_id, previous_text, edited_at) VALUES(?, ?, ?)").run(msgId, row.text, now);
      sql("UPDATE messenger_messages SET text = ? WHERE id = ?").run(nextText, msgId);
      row = sql("SELECT id, thread_id, sender_id, sender_name, text, created_at FROM messenger_messages WHERE id = ?").get(msgId);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    const editCount = Number(sql("SELECT COUNT(*) AS count FROM messenger_edits WHERE message_id = ?").get(msgId).count);
    const formatted = formatMessage(row, user.id);
    emitEvent(threadId, "edit", formatted);
    return {message: formatted, editedAt: now, editCount};
  }

  function deleteMessage(user, threadId, msgId) {
    const thread = resolveAuthorizedThread(user, threadId);
    need(Number.isSafeInteger(msgId) && msgId > 0, "invalid", 400);
    const row = sql("SELECT id, thread_id, sender_id FROM messenger_messages WHERE id = ? AND thread_id = ?").get(msgId, threadId);
    need(row, "missing", 404);
    const isModerator = user.role === "admin" || (user.role === "teacher" && ["group", "channel"].includes(thread.kind));
    need(row.sender_id === user.id || isModerator, "forbidden", 403);
    const now = Date.now();
    sql("INSERT OR IGNORE INTO messenger_deletions(message_id, deleted_by, deleted_at) VALUES(?, ?, ?)").run(msgId, user.id, now);
    emitEvent(threadId, "delete", {threadId, messageId: msgId, deletedAt: now});
    return {ok: true, threadId, messageId: msgId, deleted: true};
  }

  function getAttachment(user, attachmentId) {
    need(typeof attachmentId === "string" && /^att-[a-f0-9-]{36}$/.test(attachmentId), "missing", 404);
    const att = sql("SELECT id, message_id, thread_id, filename, mime, size, storage_name FROM messenger_attachments WHERE id = ?").get(attachmentId);
    need(att, "missing", 404);
    resolveAuthorizedThread(user, att.thread_id);
    need(!sql("SELECT 1 FROM messenger_deletions WHERE message_id = ?").get(att.message_id), "missing", 404);
    const fullPath = path.join(filesDir, att.storage_name);
    need(fs.existsSync(fullPath), "missing", 404);
    return {filename: att.filename, mime: att.mime, size: att.size, buffer: fs.readFileSync(fullPath)};
  }

  function handleCall(user, threadId, body) {
    const thread = resolveAuthorizedThread(user, threadId);
    need(thread.kind === "family" || thread.kind === "teacher", "forbidden", 403);
    const action = body?.action;
    need(["start", "accept", "end"].includes(action), "invalid", 400);
    const now = Date.now();
    if (action === "start") {
      const callId = "call-" + randomUUID();
      sql("INSERT INTO messenger_calls(id, thread_id, initiator_id, status, started_at, ended_at) VALUES(?, ?, ?, 'ringing', ?, NULL)")
        .run(callId, threadId, user.id, now);
      const payload = {callId, threadId, initiatorId: user.id, initiatorName: user.name, status: "ringing", startedAt: now};
      emitEvent(threadId, "call", payload);
      return payload;
    }
    const callId = typeof body?.callId === "string" ? body.callId.trim() : "";
    need(/^call-[a-f0-9-]{36}$/.test(callId), "invalid", 400);
    const call = sql("SELECT * FROM messenger_calls WHERE id = ? AND thread_id = ?").get(callId, threadId);
    need(call, "missing", 404);
    if (action === "accept") {
      need(call.status === "ringing", "invalid", 409);
      sql("UPDATE messenger_calls SET status = 'active' WHERE id = ? AND status = 'ringing'").run(callId);
      const payload = {callId, threadId, status: "active", acceptedBy: user.id};
      emitEvent(threadId, "call", payload);
      return payload;
    }
    sql("UPDATE messenger_calls SET status = 'ended', ended_at = ? WHERE id = ?").run(now, callId);
    const payload = {callId, threadId, status: "ended", endedBy: user.id, endedAt: now};
    emitEvent(threadId, "call", payload);
    return payload;
  }

  function markRead(user, threadId, body) {
    resolveAuthorizedThread(user, threadId);
    const msgId = body?.lastReadMessageId;
    need(Number.isSafeInteger(msgId) && msgId > 0, "invalid", 400);
    const exists = sql("SELECT id FROM messenger_messages WHERE id = ? AND thread_id = ?").get(msgId, threadId);
    need(exists, "invalid", 404);
    const now = Date.now();
    sql(`
      INSERT INTO messenger_reads(thread_id, user_id, last_read_message_id, updated_at)
      VALUES(?, ?, ?, ?)
      ON CONFLICT(thread_id, user_id) DO UPDATE SET
        last_read_message_id = MAX(messenger_reads.last_read_message_id, excluded.last_read_message_id),
        updated_at = excluded.updated_at
    `).run(threadId, user.id, msgId, now);

    const current = sql(
      "SELECT last_read_message_id FROM messenger_reads WHERE thread_id = ? AND user_id = ?"
    ).get(threadId, user.id);
    const unreadCount = sql(
      "SELECT COUNT(*) AS count FROM messenger_messages WHERE thread_id = ? AND id > ? AND sender_id != ?"
    ).get(threadId, current.last_read_message_id, user.id).count;

    return {ok: true, threadId, lastReadMessageId: current.last_read_message_id, unreadCount: Number(unreadCount)};
  }

  return {listThreads, getMessages, postMessage, editMessage, deleteMessage, getAttachment, handleCall, subscribeEvents, markRead};
}

module.exports = {createMessenger};
