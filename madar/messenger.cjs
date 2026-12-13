"use strict";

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

function createMessenger(db) {
  // Repeatable, idempotent schema migration on school.sqlite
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
  `);

  const sql = query => db.prepare(query);

  function listAllowedThreads(user) {
    const out = new Map();
    const put = entry => { if (!out.has(entry.id)) out.set(entry.id, entry); };

    if (user.role === "student") {
      // 1. Linked parents (family threads)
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
        put({
          id: `family:${p.id}:${user.id}`,
          kind: "family",
          title: `${rel} · ${p.name}`,
          avatarUrl: null,
          canPost: true
        });
      }

      // 2. Class teachers, groups, and read-only channels for currently enrolled classes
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
          put({
            id: `teacher:${c.teacherId}:${user.id}`,
            kind: "teacher",
            title: `معلم · ${c.teacherName}`,
            avatarUrl: null,
            canPost: true
          });
        }
        put({
          id: `group:${c.id}`,
          kind: "group",
          title: `گروه کلاس ${c.name}`,
          avatarUrl: null,
          canPost: true
        });
        put({
          id: `channel:${c.id}`,
          kind: "channel",
          title: `کانال کلاس ${c.name}`,
          avatarUrl: null,
          canPost: false
        });
      }
    } else if (user.role === "parent") {
      // 1. Linked active children (family threads)
      const children = sql(`
        SELECT u.id, u.name
        FROM family f
        JOIN users u ON u.id = f.student_id
        WHERE f.parent_id = ? AND u.active = 1 AND u.role = 'student'
        ORDER BY u.id
      `).all(user.id);
      for (const ch of children) {
        put({
          id: `family:${user.id}:${ch.id}`,
          kind: "family",
          title: ch.name,
          avatarUrl: null,
          canPost: true
        });
      }

      // 2. Read-only class channels of linked active children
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
        put({
          id: `channel:${c.id}`,
          kind: "channel",
          title: `کانال کلاس ${c.name}`,
          avatarUrl: null,
          canPost: false
        });
      }
    } else if (user.role === "teacher") {
      // 1. Classes owned by this teacher (group + channel, both writable by responsible teacher)
      const classes = sql(`
        SELECT id, name FROM classes WHERE teacher_id = ? ORDER BY id
      `).all(user.id);
      for (const c of classes) {
        put({
          id: `group:${c.id}`,
          kind: "group",
          title: `گروه کلاس ${c.name}`,
          avatarUrl: null,
          canPost: true
        });
        put({
          id: `channel:${c.id}`,
          kind: "channel",
          title: `کانال کلاس ${c.name}`,
          avatarUrl: null,
          canPost: true
        });
      }

      // 2. Direct teacher-student threads with active students currently enrolled in teacher's classes
      const students = sql(`
        SELECT DISTINCT u.id, u.name
        FROM classes c
        JOIN enrollment e ON e.class_id = c.id
        JOIN users u ON u.id = e.student_id
        WHERE c.teacher_id = ? AND u.active = 1 AND u.role = 'student'
        ORDER BY u.id
      `).all(user.id);
      for (const s of students) {
        put({
          id: `teacher:${user.id}:${s.id}`,
          kind: "teacher",
          title: `دانش‌آموز · ${s.name}`,
          avatarUrl: null,
          canPost: true
        });
      }
    } else if (user.role === "admin") {
      // Admin can post announcements in any class channel and participate in any class group
      const classes = sql("SELECT id, name FROM classes ORDER BY id").all();
      for (const c of classes) {
        put({
          id: `group:${c.id}`,
          kind: "group",
          title: `گروه کلاس ${c.name}`,
          avatarUrl: null,
          canPost: true
        });
        put({
          id: `channel:${c.id}`,
          kind: "channel",
          title: `کانال کلاس ${c.name}`,
          avatarUrl: null,
          canPost: true
        });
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

  function formatMessage(row, viewerId) {
    return {
      id: row.id,
      threadId: row.thread_id,
      senderId: row.sender_id,
      senderName: row.sender_name,
      text: row.text,
      createdAt: row.created_at,
      isMine: row.sender_id === viewerId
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
    const now = Date.now();

    db.exec("BEGIN IMMEDIATE");
    try {
      const inserted = sql(`
        INSERT OR IGNORE INTO messenger_messages(thread_id, sender_id, sender_name, client_message_id, text, created_at)
        VALUES(?, ?, ?, ?, ?, ?)
      `).run(threadId, user.id, user.name, clientMessageId, text, now);

      const row = sql(`
        SELECT id, thread_id, sender_id, sender_name, text, created_at
        FROM messenger_messages
        WHERE thread_id = ? AND sender_id = ? AND client_message_id = ?
      `).get(threadId, user.id, clientMessageId);
      need(row, "invalid", 500);

      // Keep sender's own read cursor up to date with their own sent message
      sql(`
        INSERT INTO messenger_reads(thread_id, user_id, last_read_message_id, updated_at)
        VALUES(?, ?, ?, ?)
        ON CONFLICT(thread_id, user_id) DO UPDATE SET
          last_read_message_id = MAX(messenger_reads.last_read_message_id, excluded.last_read_message_id),
          updated_at = excluded.updated_at
      `).run(threadId, user.id, row.id, now);

      db.exec("COMMIT");
      return {
        created: inserted.changes === 1,
        message: formatMessage(row, user.id)
      };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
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

    return {
      ok: true,
      threadId,
      lastReadMessageId: current.last_read_message_id,
      unreadCount: Number(unreadCount)
    };
  }

  return {listThreads, getMessages, postMessage, markRead};
}

module.exports = {createMessenger};
