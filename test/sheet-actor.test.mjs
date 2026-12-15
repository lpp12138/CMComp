import assert from "node:assert/strict";
import test from "node:test";
import { encodeRows, decodeRows } from "../src/sheets.js";
import { combined } from "../src/tables.js";
import { personalHeaders } from "../src/sheetsMacro.js";

const first = "2026-12-15T12:00:00.000Z";
const second = "2026-12-15T12:01:00.000Z";
function row(item, status, stamp, actor, note = "") {
  const values = Array(26).fill("");
  values.splice(0, 9, 1, "东1", "J32a", "Demo", item, 500, 1, status, "Owner");
  values[14] = "b";
  values[15] = item;
  values[17] = note;
  values[18] = stamp;
  values[25] = actor;
  return values;
}
test("latest manual edit keeps its own note, editor and timestamp after product edits", () => {
  const old = row("A", "其他", first, "Old", "旧备注");
  const recent = row("B", "未购买", second, "Editor");
  for (const rows of [
    [old, recent],
    [recent, old],
  ]) {
    const table = decodeRows(rows, "Owner");
    table.items[0].quantity = 7;
    const saved = encodeRows(table, "Owner");
    assert.deepEqual(
      saved.map((r) => [r[7], r[17], r[18], r[25]]),
      [
        ["未购买", "", second, "Editor"],
        ["", "", "", ""],
      ],
    );
    const team = combined("Demo", "Owner", [
      { login: "Owner", table: decodeRows(saved, "Owner") },
    ]);
    assert.equal(team.booths[0].progressBy, "Editor");
    assert.equal(team.booths[0].progressAt, second);
    assert.equal(team.booths[0].progress, "pending");
    assert.equal(team.items[0].requesterId, "Owner");
  }
});
test("progress-only rows keep the sheet editor independently of page ownership", () => {
  const manual = row("", "其他", second, "Editor", "休息");
  manual[14] = "@CMComp-progress";
  const table = decodeRows(
    [row("A", "已购买", first, "Owner"), manual],
    "Owner",
  );
  assert.equal(encodeRows(table, "Owner")[1][25], "Editor");
  const {
    booths: [b],
  } = combined("Demo", "Owner", [{ login: "Owner", table }]);
  assert.equal(b.progressBy, "Editor");
  assert.equal(b.progressNote, "休息");
  delete table.updates[0].progressBy;
  assert.equal(encodeRows(table, "Owner")[1][25], "Owner");
});
test("pre-editor schemas default to the tab owner", () => {
  assert.equal(personalHeaders[18], "进度更新时间");
  assert.equal(personalHeaders[25], "进度修改人");
  for (const width of [17, 25]) {
    const table = decodeRows(
      [row("A", "在排", first, "").slice(0, width)],
      "Owner",
    );
    assert.equal(table.booths[0].progressBy, "Owner");
    assert.equal(encodeRows(table, "Owner")[0][25], "Owner");
  }
});
