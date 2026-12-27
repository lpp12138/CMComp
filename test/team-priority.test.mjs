import test from "node:test";
import assert from "node:assert/strict";
import { cloudEdit, shareAction } from "../src/teamCloud.js";
import { encodeRows, decodeRows } from "../src/sheets.js";
import { combined } from "../src/tables.js";

for (const kind of ["github", "sheets"]) {
  test(
    kind +
      " team priority survives republishing, reset and different member order",
    () => {
      const records = [];
      const booth = {
        id: "b",
        name: "Circle",
        day: 1,
        hall: "东1",
        space: "A01",
      };
      function team() {
        return combined("test", "a", records);
      }
      function submit(login, data, sharing = false) {
        const next = cloudEdit(
          { team: team(), records, client: { login, event: "C109" }, kind },
          sharing ? "share" : "booths/" + team().booths[0].id,
          sharing ? "POST" : "PATCH",
          data,
        );
        const table =
          kind === "sheets"
            ? decodeRows(encodeRows(next.table, login), login)
            : JSON.parse(JSON.stringify(next.table));
        const prior = records.find((r) => r.login === login);
        if (prior) prior.table = table;
        else records.push({ login, table });
      }
      function share(login, color) {
        submit(login, shareAction({ ...booth, color }, { items: [] }), true);
      }
      share("a", 11);
      share("b", 5);
      assert.equal(team().booths[0].priority, 5);
      submit("c", { priorityOverride: 18 });
      assert.throws(
        () => submit("a", { priorityOverride: 2, expectedPriority: null }),
        { status: 409 },
      );
      share("b", 7);
      records.reverse();
      assert.equal(team().booths[0].priority, 18);
      assert.equal(team().booths[0].color, 7);
      submit("a", { priorityOverride: 0 });
      assert.equal(team().booths[0].priority, 0);
      submit("b", { priorityOverride: null });
      assert.equal(team().booths[0].priority, 7);
      assert.equal(team().booths[0].progressAt, "");
      assert.equal(team().items.length, 0);
      assert.equal(team().shares.length, 2);
      assert.throws(() => submit("a", { priorityOverride: -1 }));
    },
  );
}

test("Sheets metadata has distinct IDs and survives legacy booth-only rewrites", () => {
  const priorityAt = "2026-12-27T02:00:00.000Z";
  const booths = [3, 9, 15].map((color, n) => ({
    day: 1,
    hall: "东1",
    space: "A0" + n,
    name: "Circle " + n,
    id: "C109:" + n,
    progress: "pending",
    color,
  }));
  const priorities = booths.map(({ day, hall, space, name }, n) => ({
    day,
    hall,
    space,
    name,
    priorityAt,
    priorityOverride: [0, null, 18][n],
  }));
  const table = { version: 1, booths, priorities, items: [] };
  const rows = encodeRows(table, "Alice");
  assert.equal(rows.length, 9);
  assert.equal(new Set(rows.map((row) => row[14])).size, 9);
  // An old client saves unrecognized records as pending, without the original
  // timestamp. It can also remove notes when republishing.
  for (const row of rows.slice(booths.length)) {
    row[7] = "未购买";
    row[13] = row[18] = "";
  }
  const saved = decodeRows(rows, "Alice");
  assert.deepEqual(
    saved.booths.map((b) => b.color),
    [3, 9, 15],
  );
  assert.deepEqual(saved.priorities, priorities);
  assert.deepEqual(saved.items, []);
  assert.deepEqual(encodeRows(saved, "Alice"), encodeRows(table, "Alice"));
});
