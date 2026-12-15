import test from "node:test";
import assert from "node:assert/strict";
import { makeTable, combined, rowKey } from "../src/tables.js";
const a = {
  id: "a",
  sourceId: "C109:1",
  day: 1,
  hall: "东1",
  space: "カ23",
  name: "示例",
  note: "private",
  description: "private",
  imageUrl: "blob:local",
};
const b = { ...a, id: "b", sourceId: "C109:2", name: "not selected" };
const personal = {
  booths: [a, b],
  items: [
    {
      id: "i",
      boothId: "a",
      name: "本",
      quantity: 1,
      price: 300,
      status: "bought",
    },
    { id: "j", boothId: "b", name: "private" },
  ],
};
test("share includes chosen purchases only and no private local fields", () => {
  const table = makeTable(personal, new Set([rowKey(a)]));
  assert.equal(table.items.length, 1);
  assert.doesNotMatch(JSON.stringify(table), /private|blob:|not selected/);
  const map = combined("example", "a", [
    { login: "a", table },
    { login: "b", table },
  ]);
  assert.equal(map.booths.length, 1);
  assert.deepEqual(map.booths[0].owners, ["a", "b"]);
  assert.equal(map.items[1].boothId, map.booths[0].id);
  assert.equal(map.booths[0].progressBy, "b");
  assert.equal(map.booths[0].progress, "bought");
  assert.equal(map.items[1].requesterId, "b");
});
test("another device preserves unmodified remote-only rows", () => {
  const chosen = new Set([rowKey(a)]);
  const previous = makeTable(personal, chosen, null, true);
  assert.equal(previous.booths[0].note, "private");
  assert.deepEqual(
    makeTable({ booths: [], items: [] }, chosen, previous),
    previous,
  );
  assert.deepEqual(makeTable(personal, new Set(), previous).items, []);
});
