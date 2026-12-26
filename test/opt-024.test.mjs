import assert from "node:assert/strict";
import test from "node:test";
import { boothQuery, searchCircles } from "../src/discovery.js";

test("digit ranges do not collapse to a single booth", () => {
  for (const query of [
    "A1-3",
    "Ａ１－３",
    "東1「あ」1 – 3b",
    "火 東イ1ー3",
    "西 ke 1−3",
    "A1—3",
    "A1‐3",
  ])
    assert.equal(boothQuery(query, "C109"), null, query);
});

test("block separators still resolve a single table and side", () => {
  for (const [query, plain] of [
    ["A-13", "A13"],
    ["東1-「あ」－１３ｂ", "東1あ13b"],
    ["火 東イー13a", "火 東イ13a"],
    ["ke-13b", "ke 13b"],
  ]) {
    const booth = boothQuery(query, "C109");
    assert.ok(booth, query);
    const expected = boothQuery(plain, "C109");
    if (expected.query) expected.query = query.slice(2);
    assert.deepEqual(booth, expected, query);
  }
});

test("directory search keeps ranges as text and avoids false table matches", () => {
  const booths = [
    { id: 1, name: "Prints", space: "A13" },
    { id: 2, name: "Books A1-3", space: "B02" },
    { id: 3, name: "Collection", space: "A1-3" },
  ];
  const ids = (query) =>
    searchCircles(booths, [], { query, event: "C109" }).map((b) => b.id);
  assert.deepEqual(ids("A1-3"), [2]);
  assert.deepEqual(ids("A-13"), [1]);
});
