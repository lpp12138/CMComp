import test from "node:test";
import assert from "node:assert/strict";
import { combined, makeTable, rowKey } from "../src/tables.js";

const old = {
  id: "old",
  sourceId: "C109:123",
  name: "A",
  space: "A01",
  hall: "西1",
  day: 1,
};
const current = { ...old, id: "new" };
const chosen = new Set([rowKey(current)]);
const teamItem = {
  id: "team-7",
  boothId: "old",
  quantity: 3,
  purchased: 1,
  price: 600,
  name: "本",
};
const previous = {
  booths: [old],
  items: [teamItem, { ...teamItem, id: "obsolete" }],
};
const personal = { booths: [current], items: [] };

test("104 republish reattaches team purchases once, including handwritten rows", () => {
  for (const sourceId of [old.sourceId, undefined]) {
    const local = { ...personal, booths: [{ ...current, sourceId }] };
    const remote = { ...previous, booths: [{ ...old, sourceId }] };
    const keys = new Set([rowKey(local.booths[0])]);
    const next = makeTable(local, keys, remote);
    assert.deepEqual(next.items, [{ ...teamItem, boothId: "new" }]);
    assert.equal(teamItem.boothId, "old");
    assert.deepEqual(makeTable(local, keys, next), next);
    const merged = combined("repo", "me", [{ login: "me", table: next }]);
    assert.equal(merged.items[0].boothId, merged.booths[0].id);
    assert.deepEqual(makeTable(local, new Set(), remote).items, []);
  }
});

test("104 local copies win and ambiguous reimports fail before publishing", () => {
  const copy = { ...teamItem, boothId: "new", quantity: 9 };
  const next = makeTable({ ...personal, items: [copy] }, chosen, previous);
  assert.equal(next.items.length, 1);
  assert.equal(next.items[0].quantity, 9);
  const other = { ...old, id: "other" };
  assert.throws(
    () =>
      makeTable({ ...personal, booths: [current, other] }, chosen, previous),
    /A01/,
  );
  assert.throws(
    () => makeTable(personal, chosen, { ...previous, booths: [old, other] }),
    /A01/,
  );
  const exact = makeTable(
    { ...personal, booths: [old, other] },
    chosen,
    previous,
  );
  assert.deepEqual(exact.items, [teamItem]);
});
