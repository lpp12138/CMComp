import assert from "node:assert/strict";
import test from "node:test";
import { localDirectoryRows, searchCircles } from "../src/discovery.js";

test("browsing or sorting a large local directory does not copy offscreen cards", () => {
  let reads = 0;
  const booths = Object.freeze(
    Array.from({ length: 12000 }, (_, i) =>
      Object.freeze({
        id: i,
        day: (i % 2) + 1,
        name: "社団" + (11999 - i),
        get description() {
          reads++;
          return "長文";
        },
      }),
    ),
  );
  const rows = localDirectoryRows(booths, [], { day: 1, order: "name" });
  assert.equal(rows.length, 6000);
  assert.equal(reads, 0);
  const expected = booths
    .filter((b) => b.day === 1)
    .sort((a, b) => a.name.localeCompare(b.name, "ja"));
  rows.forEach((row, i) => assert.equal(row, expected[i]));
});

test("local list preserves ranking, numeric space order, and preference badges", () => {
  const booths = Object.freeze([
    { name: "青空", day: 1, hall: "东1", space: "A10" },
    { name: "星", day: 1, hall: "东1", space: "A2" },
    { name: "青", day: 2, hall: "东1", space: "A1" },
  ]);
  const ranked = localDirectoryRows(booths, [], { query: "青" }, {}, ["星"]);
  assert.deepEqual(ranked, [booths[2], booths[0], booths[1]]);
  const sorted = localDirectoryRows(booths, [], { order: "space" });
  assert.deepEqual(sorted, [booths[1], booths[0], booths[2]]);
  const args = [booths, [], { preferred: true }, { include: "星" }];
  const preferred = localDirectoryRows(...args);
  assert.deepEqual(preferred, searchCircles(...args));
  assert.deepEqual(preferred[0].reasons, ["星"]);
  assert.ok(booths.every((b) => !("reasons" in b)));
  assert.deepEqual(localDirectoryRows(preferred, [], {})[0].reasons, []);
});
