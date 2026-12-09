export {LessonStudio} from "./studio.mjs";
import {hostedStudio} from "./studio.mjs";
import tutor from "../conversation.cjs";

const origin = "https://behjat-vr.github.io";
const model = "@cf/qwen/qwen3.8-27b";
const maxBytes = 96 * 1024;
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  Vary: "Origin"
};
const json = (data,status = 200) => Response.json(data,{status,headers});

async function readBody(request) {
  if (!request.body || Number(request.headers.get("Content-Length")) > maxBytes) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8",{fatal:true});
  let length = 0, text = "";
  try {
    while (true) {
      const {value,done} = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value,{stream:true});
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export default {
  async fetch(request,env) {
    const route=new URL(request.url).pathname;
    if (!["/api/tutor/conversation","/api/studio","/api/public-studio"].includes(route)) return json({error:"missing"},404);
    if (request.headers.get("Origin") !== origin) return json({error:"origin"},403);
    if (request.method === "OPTIONS") return new Response(null,{status:204,headers});
    if (request.method !== "POST") return json({error:"method"},405);
    if (!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type") || "")) return json({error:"content-type"},415);

    const body = await readBody(request);
    if (route==="/api/studio" || route==="/api/public-studio") return hostedStudio(request,env,body,json);
    const text = tutor.childText(body?.text);
    if (!text) return json({error:"invalid-request"},400);
    const board = tutor.boardPrompt(body.practice);
    if (board === null) return json({error:"invalid-request"},400);
    if (tutor.contactInfo(text) || tutor.containsSecret(text)) return json({error:"personal-info"},422);
    if (tutor.needsAdult(text)) return json({source:"adult-support",reply:tutor.adult});

    if (request.headers.get("Authorization") && env.STUDIO) {
      const probe = await hostedStudio(request,env,{action:"conversation-tool",text,studioContext:body.studioContext},json);
      if (probe.ok) {
        const probed = await probe.clone().json();
        if (probed.matched) {
          const {matched, ...payload} = probed;
          void matched;
          return json(payload,200);
        }
      }
    }

    try {
      const {success} = await env.CHAT_LIMIT.limit({key:"public-classroom"});
      if (!success) return json({error:"conversation-unavailable",retryIn:60},429);
      const messages = [
        {role:"system",content:[tutor.conversationPrompt,board,body.activities === true ? tutor.activityPrompt + "\n" + tutor.editorPrompt(body.editor) : "","/no_think"].join("\n")},
        ...tutor.historyMessages(body.history,true),
        {role:"user",content:text}
      ];
      const result = await env.AI.run(model,{messages,max_tokens:600,temperature:0.35,chat_template_kwargs:{enable_thinking:false}});
      const content = result.choices?.[0]?.message?.content ?? result.response;
      const answer = typeof content === "string" ? content.replace(/<think>[\s\S]*?<\/think>/gi,"").trim() : "";
      if (!answer || /<\/?think>/i.test(answer) || answer.length > 1500 || tutor.contactInfo(answer) || tutor.containsSecret(answer)) {
        return json({error:"conversation-unavailable"},502);
      }
      return json({source:"model",model,reply:tutor.activityReply(answer,body.activities === true)});
    } catch (error) {
      if (Number(error.code) === 3036 || /\b3036\b|daily free allocation/i.test(String(error.message))) {
        return json({error:"daily-quota"},429);
      }
      return json({error:"conversation-unavailable",reason:"provider-503"},503);
    }
  }
};
