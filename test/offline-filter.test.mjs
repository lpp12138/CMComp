import test from "node:test";
import assert from "node:assert/strict";
import {
  rangeError,
  scopeKey,
  scopeOptions,
  selectBooths,
} from "../src/offlineScope.js";

const booths = [
  { id: 1, day: 1, hall: "东7", space: "A12ab", name: "Ｃafe", marked: true },
  { id: 2, day: 1, hall: "東７", space: "Ａ０１ｂ", author: "Cafe [A]" },
  { id: 3, day: 2, hall: "东7", space: "A01a", name: "Cafe", marked: true },
  { id: 4, day: 1, hall: "南2", space: "a01a", marked: true },
  { id: 5, day: 1, hall: "东1", space: "イ29b", marked: true },
  { id: 6, day: 1, hall: "西2", space: "い29ab" },
  { id: 7, day: 1, hall: "东7", space: "E06a", name: "Cafe", marked: true },
  { id: 8, name: "Unassigned" },
].map(Object.freeze);
Object.freeze(booths);
const ids = (scope) => selectBooths(booths, scope).map((b) => b.id);

test("offline filters combine without reordering or changing the library", () => {
  const scope = {
    day: "1",
    hall: "東７",
    block: "Ａ",
    from: "1",
    to: "12",
    query: "cAfE",
  };
  assert.deepEqual(ids(scope), [1, 2]);
  assert.deepEqual(ids({ ...scope, starred: true }), [1]);
  assert.deepEqual(ids({ ...scope, day: 2 }), [3]);
  assert.deepEqual(ids({ ...scope, hall: "南2" }), []);
  assert.deepEqual(
    ids({}),
    booths.map((b) => b.id),
  );
});

test("offline block filters distinguish printed variants and normalize width", () => {
  assert.deepEqual(ids({ block: "A" }), [1, 2, 3]);
  assert.deepEqual(ids({ block: "a" }), [4]);
  assert.deepEqual(ids({ block: "ｲ" }), [5]);
  assert.deepEqual(ids({ block: "い" }), [6]);
  assert.deepEqual(ids({ hall: "东7" }), [1, 2, 3, 7]);
});

test("desk endpoints include both sides and exclude unassigned records", () => {
  assert.deepEqual(ids({ from: "1", to: "1" }), [2, 3, 4]);
  assert.deepEqual(ids({ from: 12, to: "" }), [1, 5, 6]);
  assert.deepEqual(ids({ from: "", to: 6 }), [2, 3, 4, 7]);
  assert.deepEqual(ids({ from: 1, to: 9999 }), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(rangeError({ from: "", to: "" }), "");
});

test("invalid desk ranges never broaden an offline download", () => {
  for (const [from, to] of [
    ["12", "11"],
    ["0", ""],
    ["", "10000"],
    ["-1", "10"],
    ["1.5", ""],
    ["", "4a"],
  ]) {
    assert.ok(rangeError({ from, to }), JSON.stringify({ from, to }));
    assert.deepEqual(ids({ from, to }), []);
  }
});

test("offline search treats author and desk substrings as literal text", () => {
  assert.deepEqual(ids({ query: "[a]" }), [2]);
  assert.deepEqual(ids({ query: "Ａ０１" }), [2, 3, 4]);
  assert.deepEqual(ids({ query: ".*" }), []);
  assert.deepEqual(ids({ query: "unassigned" }), [8]);
});

test("scope options deduplicate spelling variants without losing distinct blocks", () => {
  const options = scopeOptions(booths);
  assert.deepEqual(options.day, ["1", "2"]);
  assert.deepEqual(options.hall, ["东7", "南2", "东1", "西2"].sort());
  assert.deepEqual(options.block, ["A", "a", "E", "イ", "い"].sort());
});

test("equivalent range inputs reuse the same pack key", () => {
  const scope = { day: 1, hall: "东7", block: "A", from: 1, query: "cafe" };
  const key = scopeKey(scope);
  assert.equal(
    scopeKey({
      day: "1",
      hall: "東７",
      block: "Ａ",
      from: "０１",
      query: " Cafe ",
    }),
    key,
  );
  for (const change of [
    { day: 2 },
    { block: "a" },
    { to: 10 },
    { starred: true },
  ])
    assert.notEqual(scopeKey({ ...scope, ...change }), key);
});

test("offline color filters only include active favorites of that color", () => {
  const sample = [
    { id: "a", marked: true, color: 18 },
    { id: "b", marked: false, color: 18 },
    { id: "c", marked: true, color: 1 },
  ];
  assert.deepEqual(selectBooths(sample, { color: "18" }), [sample[0]]);
  assert.notEqual(scopeKey({ color: "18" }), scopeKey({ color: 1 }));
});
