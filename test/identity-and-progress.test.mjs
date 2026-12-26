import test from "node:test";
import assert from "node:assert/strict";
import { matches } from "../agent/catalogEditor.js";
import { decodeRows, encodeRows } from "../src/sheets.js";
import { purchasedQuantity } from "../src/shopping.js";

test("favorite edits preserve distinct Japanese names without a web ID", () => {
  const row = { name: "ビール", day: 1, space: "A01a" };
  assert.equal(matches(row, { ...row, name: "ビル" }), false);
  assert.equal(matches(row, { ...row, name: "「ﾋﾞｰﾙ」", space: "A-1a" }), true);
  assert.equal(matches({ ...row, name: "" }, { ...row, name: "" }), false);
  assert.equal(matches({ ...row, webId: "7" }, { webId: 7 }), true);
});

test("manual sheet edits win over undated pending defaults regardless of row order", () => {
  function line(status, note, by, date = "") {
    const row = [1, "东7", "A01a", "社团", "本", 100, 1, status];
    row[17] = note;
    row[18] = date;
    row[25] = by;
    return row;
  }
  const initial = line("未购买", "", "Alice");
  const bought = line("已购买", "现金", "Bob");
  for (const rows of [
    [initial, bought],
    [bought, initial],
  ]) {
    const [b] = decodeRows(rows, "Alice").booths;
    assert.deepEqual(
      [b.progress, b.progressNote, b.progressBy],
      ["bought", "现金", "Bob"],
    );
  }
  const reset = line("未购买", "", "Carol", "2026-12-23T08:00:00Z");
  assert.equal(
    decodeRows([bought, reset], "Alice").booths[0].progress,
    "pending",
  );
});

test("same member and timestamp keep the first equal-rank edit regardless of note", () => {
  const at = "2026-12-23T08:00:00Z";
  function line(status, note, by) {
    const row = [1, "东7", "A01a", "社团", "本", 100, 2, status];
    row[17] = note;
    row[18] = at;
    row[25] = by;
    return row;
  }
  const bought = line("已购买", "", "Alice");
  bought[21] = 0;
  const queued = line("在排", "排队中", "Bob");
  const pending = line("未购买", "待确认", "Carol");
  for (const [rows, expected] of [
    [
      [bought, queued],
      ["bought", "", "Alice"],
    ],
    [
      [queued, bought],
      ["queued", "排队中", "Bob"],
    ],
    [
      [pending, bought],
      ["bought", "", "Alice"],
    ],
    [
      [bought, pending],
      ["bought", "", "Alice"],
    ],
    [
      [line("未购买", "", "Bob"), pending],
      ["pending", "", "Bob"],
    ],
  ]) {
    const [b] = decodeRows(rows, "Owner").booths;
    assert.deepEqual([b.progress, b.progressNote, b.progressBy], expected);
  }
  const table = decodeRows([bought, queued], "Owner");
  const saved = decodeRows(encodeRows(table, "Owner"), "Owner");
  assert.deepEqual(
    saved.items.map((i) => purchasedQuantity(i, saved.booths[0])),
    [0, 2],
  );
});
