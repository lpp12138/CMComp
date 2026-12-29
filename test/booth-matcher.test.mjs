import { test } from "node:test";
import assert from "node:assert/strict";
import { hasPlacement, lookupBooth } from "../src/lookupBooth.js";
import { boothMatcher } from "../src/layout.js";

test("reused searches respect day, desk side, aliases and text fallback", () => {
  const search = boothMatcher("Ｎ－０１ａ");
  const row = { day: 1, hall: "东7", space: "N01b" };
  assert.equal(search(row), false);
  assert.equal(search({ ...row, space: "N01ab" }), true);
  assert.equal(search({ ...row, space: "N1a", day: 3 }), false);
  assert.equal(search({ ...row, space: "N1a" }), true);
  assert.equal(search({ ...row, author: "n01A" }), true);
  assert.equal(boothMatcher("東７")(row), true);
  assert.equal(boothMatcher("Ｃafe")({ ...row, circleNote: "CAFＥ" }), true);
  assert.equal(boothMatcher("   ")(row), true);
});

test("an incomplete オ08b preview still checks the printed list", async () => {
  const target = { day: 1, block: "オ", code: "オ08", side: "b" };
  const previews = ["オ08", "オ08a", "オ09b", "お08b"].map((space) => ({
    day: 1,
    space,
    webId: space,
    mapPreview: true,
  }));
  previews.push({ day: 2, space: "オ08b", webId: "other", mapPreview: true });
  assert.equal(hasPlacement(previews, target), false);
  const reads = [];
  const rows = await lookupBooth(
    target,
    async (_, { tiles }) => {
      reads.push(!!tiles);
      return {
        status: "ready",
        rows: tiles ? previews : [{ day: 1, space: "オ０８ｂ", webId: "hit" }],
      };
    },
    new AbortController().signal,
  );
  assert.deepEqual(reads, [true, false]);
  assert.equal(hasPlacement(rows, target), true);
});
