import test from "node:test";
import assert from "node:assert/strict";
import { decodeRows } from "../src/sheets.js";
import { combined } from "../src/tables.js";
function record(login, at, phase) {
  const row = Array(26).fill("");
  Object.assign(row, [1, "东7", "A01a", "Test", "Book", 500, 1, phase]);
  row[18] = at;
  return { login, table: decodeRows([row], login) };
}
for (const [label, oldTime, newTime] of [
  ["offset", "2026-12-29T10:00:00+08:00", "2026-12-29T02:10:00.000Z"],
  ["precision", "2026-12-29T02:00:00Z", "2026-12-29T02:00:00.500Z"],
  ["canonical", "2026-12-29T02:00:00.000Z", "2026-12-29T02:00:00.500Z"],
])
  test("latest shared progress " + label, () => {
    const rows = [
      record("old", oldTime, "在排"),
      record("new", newTime, "已购买"),
    ];
    assert.ok(Date.parse(oldTime) < Date.parse(newTime));
    for (const order of [rows, rows.slice().reverse()]) {
      const b = combined("demo", "old", order).booths[0];

      assert.equal(b.progress, "bought");
      assert.equal(b.progressBy, "new");
    }
  });
