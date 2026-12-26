import assert from "node:assert/strict";
import test from "node:test";
import { chooseLanguage } from "../src/i18n.js";
import { formatUI } from "../scripts/ui-language.mjs";
import messages from "../src/messages.json" with { type: "json" };
test("system language and explicit language select separate locales", () => {
  for (const [system, language] of Object.entries({
    "zh-HK": "zh-TW",
    "zh-Hant-TW": "zh-TW",
    "ja-JP": "ja",
    "ko-KR": "ko",
    ko: "ko",
    "en-GB": "en",
    "zh-CN": "zh-CN",
  })) {
    assert.equal(chooseLanguage("auto", system), language);
    assert.equal(chooseLanguage("ja", system), "ja");
  }
});
test("only display labels are translated, not values, user content or state tests", () => {
  const { code } = formatUI(
    'const x=<button value="未购买" title="品书库">{label}{phase==="在排"?"购买清单":name}</button>',
    "sample.jsx",
  );
  assert.ok(code.includes('value="未购买"'));
  assert.ok(code.includes('title={__ui("品书库")}'));
  assert.ok(code.includes('{label}{phase==="在排"?__ui("购买清单"):name}'));
  for (const k of [
    "摊位地图",
    "品书库",
    "队伍列表",
    "购买清单",
    "打开原网页",
    "重新加载",
    "企业摊",
    "社团列表",
    "活动届次",
    "未购买",
    "在排",
    "已购买",
    "其他",
  ]) {
    assert.equal(messages[k]?.length, 4, k);
    assert.ok(
      messages[k].every((v) => v.trim()),
      k,
    );
  }
});

test("every UI message includes a nonempty Korean translation", () => {
  for (const [key, translations] of Object.entries(messages)) {
    assert.ok(translations[3]?.trim(), key);
  }
});
