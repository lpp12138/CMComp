import { test } from "node:test";
import assert from "node:assert/strict";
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
