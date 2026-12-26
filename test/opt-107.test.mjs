import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { sheetQueue } from "../src/sheetQueue.js";
import { storage, newAction } from "../src/teamBoard.js";
import { combined } from "../src/tables.js";
import { encodeRows, decodeRows } from "../src/sheets.js";

for (const [mode, method, conflict] of [
  ["reordered", "PATCH", false],
  ["deleted", "DELETE", false],
  ["changed purchase count", "PATCH", true],
  ["provisional", "PATCH", true],
  ["missing on provisional deletion", "DELETE", true],
  ["different id", "PATCH", true],
]) {
  test("Sheets restart after lost acknowledgement: " + mode, async () => {
    const store = storage(["opt-107", mode]);
    const login = "amy";
    const id = mode.includes("provisional") ? "row-2" : "book";
    const item = {
      id,
      boothId: "one",
      name: "Book",
      price: 500,
      quantity: 2,
      purchased: 1,
    };
    let table = {
      version: 1,
      booths: [
        { name: "Circle", day: 1, hall: "東", space: "A10", id: "one" },
      ],
      items: [item, { ...item, id: "other" }],
    };
    let writes = 0;
    const client = {
      login,
      versionedWrite: true,
      async write(next) {
        writes++;
        table = decodeRows(encodeRows(next, login), login);
        throw Object.assign(Error("response lost"), { status: 503 });
      },
    };
    function open() {
      const records = [{ login, sha: String(writes), table }];
      return sheetQueue({
        initial: {
          repo: mode,
          kind: "sheets",
          client,
          records,
          team: combined(mode, login, records),
        },
        store,
        active: () => true,
        receive() {},
        report() {},
        pending() {},
      });
    }
    const first = open();
    await first.send(newAction("items/amy:" + id, method, { quantity: 3 }));
    await first.resume();
    assert.equal((await store.list()).length, 1);
    if (mode === "reordered") table.items.reverse();
    if (mode === "changed purchase count") table.items[0].purchased = 2;
    if (mode === "different id") table.items[0].id = "replacement";
    await open().resume();
    assert.equal(writes, 1);
    assert.equal((await store.list()).length, 0);
    assert.equal((await store.list(true)).length, Number(conflict));
  });
}
