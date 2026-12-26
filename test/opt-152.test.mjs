import assert from "node:assert/strict";
import test from "node:test";
import {
  chooseLanguage,
  locale,
  syncLanguage,
  tr,
  translateFor,
} from "../src/i18n.js";

test("auto uses the first supported language in browser order", () => {
  for (const [languages, expected] of [
    [["fr-FR", "en-GB", "ja"], "en"],
    [["de", "zh-Hans", "ko-KR"], "zh-CN"],
    [["fr", "zh-Hant-HK", "en"], "zh-TW"],
    [["fr", "ko_KR", "en"], "ko"],
    [["enochian", "jam", "ja-JP"], "ja"],
    [["fr", "de"], "zh-CN"],
    [[], "zh-CN"],
  ]) {
    assert.equal(chooseLanguage("auto", languages), expected);
  }
});

test("system preview, active translations and manual overrides stay in sync", (t) => {
  const browser = { language: "fr", languages: ["fr", "en-US"] };
  const storage = {};
  for (const [key, value] of Object.entries({ navigator: browser, localStorage: storage })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  assert.deepEqual(syncLanguage(), { preference: "auto", language: "en" });
  assert.equal(locale, "en-US");
  assert.equal(tr("摊位地图"), translateFor("摊位地图", "en"));
  storage["cmcomp.lang"] = "ja";
  browser.languages = ["fr", "ko-KR"];
  assert.equal(chooseLanguage("auto"), "ko");
  assert.deepEqual(syncLanguage(), { preference: "ja", language: "ja" });
  assert.equal(locale, "ja-JP");
  storage["cmcomp.lang"] = "auto";
  assert.equal(syncLanguage().language, "ko");
  browser.language = "zh-HK";
  browser.languages = [];
  assert.equal(syncLanguage().language, "zh-TW");
  delete browser.languages;
  assert.equal(syncLanguage().language, "zh-TW");
});
