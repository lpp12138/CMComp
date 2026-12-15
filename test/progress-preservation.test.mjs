import test from "node:test";
import assert from "node:assert/strict";
import { combined, makeTable, rowKey, boothKey } from "../src/tables.js";
import { cloudEdit, shareAction, writeCloud } from "../src/teamCloud.js";
import { changes, preserveSheetProgress } from "../src/gitSync.js";

const booth = { day: 1, hall: "东1", space: "J32a", name: "Demo", id: "one" };
const manual = {
  progress: "other",
  progressNote: "售罄",
  progressBy: "Editor",
  progressAt: "2026-12-15T05:00:00.000Z",
};
const local = {
  ...booth,
  progress: "queued",
  progressAt: "2026-12-15T05:10:00.000Z",
};
const personal = {
  personal: true,
  booths: [local],
  items: [
    { id: "book", boothId: local.id, name: "Book", quantity: 3, price: 500 },
  ],
};
const record = {
  login: "A",
  sha: "r",
  table: { version: 1, booths: [{ ...booth, ...manual }], items: [] },
};
function connect(records = [record]) {
  return {
    kind: "sheets",
    client: { login: "A" },
    records,
    auto: { ids: [booth.id] },
    team: combined("Test", "A", records),
  };
}

test("publishing private purchases preserves all manual progress fields, even after reimport", () => {
  const connection = connect();
  const reimport = { ...local, id: "new" };
  const selected = makeTable(
    { ...personal, booths: [reimport] },
    new Set([rowKey(local)]),
    record.table,
  );
  const shared = cloudEdit(
    connection,
    "share",
    "POST",
    shareAction(local, personal),
  ).table;
  const sync = changes(connection, personal);
  for (const table of [
    shared,
    sync,
    preserveSheetProgress(connection, selected),
  ]) {
    for (const [key, value] of Object.entries(manual))
      assert.equal(table.booths[0][key], value);
  }
  assert.equal(shared.items[0].quantity, 3);
  assert.equal(sync.items[0].quantity, 3);
  assert.equal(selected.booths[0].progress, "queued");
});
test("an offline purchase replay cannot steal another member's manual progress", async () => {
  const other = { ...record, login: "B" };
  const connection = connect([other]);
  let rows = [other];
  connection.client.read = async () => rows;
  connection.client.rows = () => rows;
  connection.client.write = async (table) => {
    rows = [other, { login: "A", sha: "new", table }];
  };
  const { updated } = await writeCloud(connection, {
    id: "replay",
    path: "share",
    method: "POST",
    data: shareAction(local, personal),
  });
  for (const [key, value] of Object.entries(manual))
    assert.equal(updated.team.booths[0][key], value);
  assert.equal(updated.team.items[0].quantity, 3);
});
test("stale progress actions conflict, but a deliberate fresh progress edit can replace a sheet edit", async () => {
  const connection = connect();
  const path = "booths/" + boothKey(booth);
  const data = { progress: "bought", expectedProgressAt: "" };
  connection.client.read = async () => [record];
  await assert.rejects(
    writeCloud(connection, { path, method: "PATCH", data }),
    { status: 409 },
  );
  const { table } = cloudEdit(connection, path, "PATCH", {
    ...data,
    expectedProgressAt: manual.progressAt,
  });
  const edited = table.booths[0];
  assert.equal(edited.progress, "bought");
  assert.equal(edited.progressBy, "A");
  assert.equal(edited.progressNote, "");
  assert.ok(edited.progressAt > manual.progressAt);
});
