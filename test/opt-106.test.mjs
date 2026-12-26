import test from "node:test";
import assert from "node:assert/strict";
import { makeTable, rowKey } from "../src/tables.js";
import { changes } from "../src/gitSync.js";
import { encodeRows, decodeRows } from "../src/sheets.js";

const local = {
  id: "local",
  sourceId: "C109:1",
  day: 1,
  hall: "东1",
  space: "A01",
  name: "本机",
  progress: "bought",
  progressNote: "进度说明",
  note: "本机备注",
};
const remote = {
  ...local,
  id: "remote",
  sourceId: "C109:2",
  name: "仅远端",
  space: "A02",
  note: "已分享备注",
};
const personal = { personal: true, booths: [local], items: [] };
const chosen = new Set([local, remote].map(rowKey));
const previous = makeTable({ booths: [local, remote], items: [] }, chosen, null, true);

test("turning off local notes preserves selected remote-only notes and progress in Sheets", () => {
  const table = makeTable(personal, chosen, previous, false);
  const result = decodeRows(encodeRows(table, "me"), "me");
  assert.deepEqual(result.booths.map((b) => b.note), ["", remote.note]);
  assert.equal(result.booths[0].progressNote, local.progressNote);
  assert.equal(previous.booths[0].note, local.note);
  const unselected = makeTable(personal, new Set([rowKey(local)]), previous, true);
  assert.deepEqual(unselected.booths.map((b) => b.note), [local.note]);
});

test("automatic publication applies the same notes scope as explicit publication", () => {
  const connection = {
    client: { login: "me" },
    records: [{ login: "me", table: previous }],
    auto: { ids: [local.id], notes: false },
  };
  const next = changes(connection, personal);
  assert.deepEqual(next, makeTable(personal, chosen, previous, false));
  assert.deepEqual(next.booths.map((b) => b.note), ["", remote.note]);
});
