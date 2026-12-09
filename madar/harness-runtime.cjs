"use strict";
const {
  sensitiveTools,
  listToolsForRole,
  toOpenAITools,
  dispatchTool,
  proposeToolAction
} = require("./agent-tools.cjs");

function createCircuitBreaker({failureThreshold = 3, cooldownMs = 30_000} = {}) {
  let failures = 0;
  let openUntil = 0;
  return {
    canAttempt(now = Date.now()) {
      return now >= openUntil;
    },
    recordSuccess() {
      failures = 0;
      openUntil = 0;
    },
    recordFailure(now = Date.now()) {
      failures++;
      if (failures >= failureThreshold) {
        openUntil = now + cooldownMs;
      }
    },
    status(now = Date.now()) {
      const open = now < openUntil;
      return {
        state: open ? "open" : (failures > 0 ? "degraded" : "closed"),
        failures,
        retryInMs: open ? openUntil - now : 0
      };
    }
  };
}

async function generateWithRepair({callModel, validate, repairInstruction, fallback, breaker, now = Date.now}) {
  if (breaker && !breaker.canAttempt(now())) {
    return {value: fallback, source: "circuit-breaker-fallback", repaired: false};
  }
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await callModel(attempt === 0 ? null : (repairInstruction || "خروجی قبلی نامعتبر بود یا پاسخ را لو داد. فقط خروجی اصلاح‌شده و معتبر بده."));
      const checked = validate(raw);
      if (checked && checked.ok) {
        breaker?.recordSuccess();
        return {value: checked.value, source: attempt === 0 ? "model" : "self-repaired", repaired: attempt === 1};
      }
      lastError = checked?.reason || "invalid-output";
    } catch (err) {
      lastError = err?.message || "model-error";
      breaker?.recordFailure(now());
      if (breaker && !breaker.canAttempt(now())) break;
    }
  }
  return {value: fallback, source: "deterministic-fallback", repaired: false, reason: lastError};
}

function parseToolArguments(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

async function runAgentLoop({
  db,
  actor,
  messages,
  callModel,
  generate,
  maxSteps = 3,
  confirmSensitive = true
}) {
  const stepCap = Math.min(3, Math.max(1, Number(maxSteps) || 3));
  const allowed = new Set(listToolsForRole(actor?.role).map(t => t.name));
  const openAITools = toOpenAITools(actor?.role);
  const conversation = Array.isArray(messages) ? messages.map(m => ({...m})) : [];
  const steps = [];

  for (let step = 0; step < stepCap; step++) {
    const response = await callModel(conversation, openAITools);
    const toolCalls = Array.isArray(response?.tool_calls) ? response.tool_calls : [];

    if (!toolCalls.length) {
      return {
        status: "completed",
        text: typeof response?.content === "string" ? response.content.trim() : "",
        steps
      };
    }

    // Process at most 1 tool call per step to keep state transitions deterministic and auditable.
    const tc = toolCalls[0];
    const toolName = tc?.function?.name || tc?.name;
    const rawArgs = tc?.function?.arguments ?? tc?.arguments ?? {};
    const parsedArgs = parseToolArguments(rawArgs);

    if (!toolName || !allowed.has(toolName) || parsedArgs === null) {
      steps.push({step: step + 1, tool: String(toolName || "unknown"), ok: false, error: !allowed.has(toolName) ? "forbidden" : "invalid-args"});
      return {
        status: "blocked",
        error: !allowed.has(toolName) ? "forbidden" : "invalid-args",
        steps
      };
    }

    if (confirmSensitive && sensitiveTools.has(toolName)) {
      const pendingAction = await proposeToolAction(db, actor, toolName, parsedArgs);
      steps.push({step: step + 1, tool: toolName, ok: true, requiresConfirmation: true});
      return {
        status: "confirmation_required",
        pendingAction,
        steps
      };
    }

    let toolOutput;
    try {
      toolOutput = await dispatchTool(db, actor, toolName, parsedArgs, generate);
      steps.push({step: step + 1, tool: toolName, ok: true, data: toolOutput});
    } catch (err) {
      const errPayload = {error: err?.message || "failed", status: err?.status || 400, ...(err?.details || {})};
      steps.push({step: step + 1, tool: toolName, ok: false, error: errPayload.error});
      conversation.push(
        {role: "assistant", content: "", tool_calls: [tc]},
        {role: "tool", tool_call_id: tc.id || ("call-" + step), name: toolName, content: JSON.stringify(errPayload)}
      );
      continue;
    }

    conversation.push(
      {role: "assistant", content: "", tool_calls: [tc]},
      {role: "tool", tool_call_id: tc.id || ("call-" + step), name: toolName, content: JSON.stringify(toolOutput)}
    );
  }

  return {
    status: "max_steps_reached",
    text: "بیشینهٔ گام‌های خودکار این نوبت انجام شد.",
    steps
  };
}

module.exports = {
  createCircuitBreaker,
  generateWithRepair,
  runAgentLoop
};
