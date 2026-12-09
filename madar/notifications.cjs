"use strict";
const {createHmac} = require("node:crypto");

const privateHostPatterns = [
  /^0\./,
  /^10\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(?:1[6-9]|2\d|3[0-1])\./,
  /^\[?(?:fe80|fc00|fd[0-9a-f]{2}):/i
];

function validateWebhookUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let parsed;
  try { parsed = new URL(raw.trim()); } catch { return null; }
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === "127.0.0.1" || host === "localhost" || host === "[::1]" || host === "::1";
  if (parsed.protocol === "http:") {
    if (!isLoopback) return null;
  } else if (parsed.protocol !== "https:") {
    return null;
  }
  if (!isLoopback && privateHostPatterns.some(rx => rx.test(host))) return null;
  return parsed.toString();
}

async function sendSafetyAlert({escalationId, classId, category = "child-safety", timestamp = Date.now()} = {}) {
  const rawUrl = process.env.MADAR_SAFETY_WEBHOOK_URL;
  if (!rawUrl || !rawUrl.trim()) return {sent: false, reason: "unconfigured"};
  const target = validateWebhookUrl(rawUrl);
  if (!target) return {sent: false, reason: "invalid-url"};

  // Strictly anonymized payload — never includes learner name, message text, or credentials.
  const body = JSON.stringify({
    event: "child-safety-escalation",
    escalationId: String(escalationId || ""),
    classId: String(classId || ""),
    category: String(category),
    timestamp: Number(timestamp) || Date.now()
  });

  const headers = {"Content-Type": "application/json; charset=utf-8"};
  const secret = process.env.MADAR_SAFETY_WEBHOOK_SECRET;
  if (typeof secret === "string" && secret.trim()) {
    headers["X-Madar-Signature"] = "sha256=" + createHmac("sha256", secret.trim()).update(body).digest("hex");
  }

  try {
    const res = await fetch(target, {
      method: "POST",
      headers,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(5000)
    });
    await res.body?.cancel();
    return {sent: res.ok, status: res.status};
  } catch {
    return {sent: false, reason: "network"};
  }
}

module.exports = {validateWebhookUrl, sendSafetyAlert};
