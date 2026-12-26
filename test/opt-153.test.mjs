import { test } from "node:test";
import assert from "node:assert/strict";
import { memberTitle } from "../src/sheetsMacro.js";
import { sheetsSession } from "../src/sheets.js";
import { gasSession } from "../src/gasClient.js";
import { translateFor } from "../src/i18n.js";

test("Sheets and Apps Script reject invalid IDs with a localized alert before any request", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("Unexpected network request"));
  function localized(error) {
    for (const [locale, label] of Object.entries({
      "zh-CN": "成员 ID",
      "zh-TW": "成員 ID",
      ja: "メンバー ID",
      en: "member ID",
      ko: "팀원 ID",
    })) {
      const alert = translateFor(error.message, locale);
      assert.ok(alert.includes(label), alert);
      assert.match(alert, /1[–～~]32/);
    }
    return true;
  }
  for (const id of ["", "bad id", "部".repeat(33)]) {
    assert.throws(() => memberTitle(id), localized);
    await assert.rejects(sheetsSession({
      id,
      url: "https://docs.google.com/spreadsheets/d/test-123_abc/edit",
    }), localized);
    await assert.rejects(gasSession({ id }), localized);
  }
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(memberTitle(" ＡＢ.甲_1- "), "CM·AB.甲_1-");
});
