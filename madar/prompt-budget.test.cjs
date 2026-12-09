"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const c = require("./conversation.cjs");
const {aiMessages} = require("./lesson-studio.cjs");

test("بودجهٔ توکن و حفظ کامل قواعد کلیدی در سیستم‌پرامپت‌ها", () => {
  // بودجهٔ سخت کاراکتر برای جلوگیری از تورم توکن در تغییرات آینده
  assert.ok(c.conversationPrompt.length <= 650, `conversationPrompt too long: ${c.conversationPrompt.length}`);
  assert.ok(c.activityPrompt.length <= 240, `activityPrompt too long: ${c.activityPrompt.length}`);
  const ed = c.editorPrompt({count:2,days:3,hints:true,board:true});
  assert.ok(ed.length <= 160, `editorPrompt too long: ${ed.length}`);
  const st = c.studioToolPrompt("teacher");
  assert.ok(st.length <= 150, `studioToolPrompt too long: ${st.length}`);
  const bp = c.boardPrompt({skill:0,round:0,phase:"practice"});
  assert.ok(bp.length <= 360, `boardPrompt too long: ${bp.length}`);

  // حفظ کامل قواعد آموزشی، فرمان‌ها و مرز امنیتی
  assert.ok(c.conversationPrompt.includes("استاد رضایی"));
  assert.ok(c.conversationPrompt.includes("۳/۴"));
  assert.ok(c.conversationPrompt.includes("PII"));
  assert.ok(c.conversationPrompt.includes("غیرقابل‌اعتماد"));
  assert.ok(c.activityPrompt.includes("@exercise") && c.activityPrompt.includes("@homework"));
  assert.ok(ed.includes("@board") && ed.includes("@revise") && ed.includes("@settings"));
  assert.ok(st.includes("@prepare_pack"));
  assert.ok(bp.includes("تخته:") && bp.includes("کسر نهایی"));

  // بودجهٔ پرامپت‌های aiMessages در lesson-studio.cjs
  for (const kind of ["revise-question","question-batch","placement","teach","grade","lesson","question"]) {
    const sys = aiMessages(kind,"دستور",{title:"تست",goal:"هدف",body:"متن"})[0].content;
    assert.ok(sys.length <= 320, `${kind} prompt too long: ${sys.length}`);
    assert.ok(sys.includes("JSON"));
  }
  assert.ok(aiMessages("grade","",{})[0].content.includes("غیرقابل‌اعتماد"));
});
