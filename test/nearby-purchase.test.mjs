import test from "node:test";
import assert from "node:assert/strict";
import { nearbyPurchase } from "../src/nearbyPurchase.js";
import { mapBooths } from "../src/mapScene.js";
import { desks } from "../src/venueData.js";
import { filterWalkBooths, initialWalkFilter } from "../src/walkFilters.js";

const booth = (space, remaining = 1) => ({
  day: 1,
  id: space,
  space,
  hall: "东1",
  name: space,
  hasItems: true,
  remaining,
});

test("nearby purchase switches halves without reopening the selected circle", () => {
  const { marked, pending } = mapBooths(
    [booth("ケ53a"), booth("ケ54b"), booth("ケ54a")],
    true,
    false,
  );
  const desk = desks.get("ケ54");
  const b = nearbyPurchase(pending, marked, { ...desk, side: "a" });
  assert.equal(b.id, "b:ケ54b");
  assert.equal(b.cell.side, "b");
  assert.equal(nearbyPurchase(pending, marked, b).side, "a");
  assert.equal(nearbyPurchase(pending, marked, desk).code, "ケ53");
  assert.ok(!desk.cell.side);
});

test("completed or excluded neighbors never reappear as walking suggestions", () => {
  const rows = [booth("ケ53a"), booth("ケ54a", 0), booth("ケ54b")];
  const { marked, pending } = mapBooths(
    filterWalkBooths(rows, { ...initialWalkFilter, excluded: ["ケ54b"] }),
    true,
    true,
  );
  const { x, y, floor } = desks.get("ケ54");
  const next = nearbyPurchase(pending, marked, { x, y, floor });
  assert.equal(next.id, "b:ケ53a");
  assert.equal(nearbyPurchase(pending, marked, next), undefined);
});

test("walking shortcuts prefer the current hall, then floor, then map distance", () => {
  const origin = { group: "e7", floor: 1, x: 10, y: 10 };
  const points = [
    { ...origin, code: "upstairs", floor: 4, group: "s34" },
    { ...origin, code: "outside", group: "e123", y: 11 },
    { ...origin, code: "farther", x: 30 },
    { ...origin, code: "nearer", x: 20 },
  ];
  const pick = (n) =>
    nearbyPurchase(points.slice(0, n), new Map(), origin).code;
  assert.equal(pick(4), "nearer");
  assert.equal(pick(2), "outside");
  assert.equal(pick(1), "upstairs");
});
