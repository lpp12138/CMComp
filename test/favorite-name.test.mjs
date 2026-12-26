import assert from "node:assert/strict";
import test from "node:test";
import { editFavorite } from "../agent/favorite.mjs";

test("favorite lookup rejects a different long vowel before opening an editor", async () => {
  const page = {
    url: () => "https://webcatalog.circle.ms/circle/list",
    async goto() {},
    async close() {},
    locator(selector) {
      assert.equal(selector, "[data-webcatalog-wcid]");
      return {
        first: () => ({ async waitFor() {} }),
        evaluateAll: async () => [
          { webId: "123", text: "1日目 東「A」01a\nビル" },
        ],
      };
    },
  };
  const context = { pages: () => [], newPage: async () => page };
  await assert.rejects(
    editFavorite(context, {
      name: "ビール",
      day: 1,
      space: "A01a",
      marked: false,
    }),
    /未在官网确认目标社团/,
  );
});
