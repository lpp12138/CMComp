import test from "node:test";
import assert from "node:assert/strict";
import { combined } from "../src/tables.js";
import { encodeRows, decodeRows } from "../src/sheets.js";

for (const kind of ["github", "sheets"]) {
  test(
    kind + " priority follows active circle names when a desk changes hands",
    () => {
      const desk = { day: 1, hall: "东1", space: "A01" };
      function record(login, booths, priorities = []) {
        const table = { version: 1, items: [], booths, priorities };
        return {
          login,
          table:
            kind === "sheets"
              ? decodeRows(encodeRows(table, login), login)
              : table,
        };
      }
      const old = record(
        "old",
        [],
        [
          {
            ...desk,
            name: "Circle A",
            priorityAt: "2026-12-01T01:00:00Z",
            priorityOverride: 1,
          },
        ],
      );
      const newer = record("current", [
        { ...desk, name: "Circle B", id: "b", color: 8 },
      ]);
      const alias = record("alias", [
        { ...desk, name: "Circle Ａ", id: "a", color: 9 },
      ]);
      const list = (records) => combined("test", "me", records).booths;
      const [current] = list([old, newer]);
      assert.equal(current.priority, 8);
      assert.equal(current.priorityOverride, null);
      assert.ok(!current.priorityAt);
      for (const records of [
        [old, newer, alias],
        [alias, newer, old],
      ]) {
        const booths = list(records);
        assert.equal(booths.length, 1);
        assert.equal(booths[0].priority, 1);
        assert.equal(booths[0].color, 8);
        assert.equal(booths[0].owners.length, 2);
      }
    },
  );
}
