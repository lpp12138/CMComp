import test from "node:test";
import assert from "node:assert/strict";
import { itinerary } from "../src/venueWalk.js";

test("aisles measure an off-grid closure from the pin, including the half-step margin", () => {
  const start = { id: "a", group: "e123", floor: 1, x: 250, y: 282 };
  const end = { ...start, id: "b", x: 255 };
  const path = (...barriers) =>
    itinerary({ start, end, barriers }).legs[0].edges[0].path;
  const direct = path();
  assert.deepEqual(direct, [
    { x: 250, y: 282, floor: 1 },
    { x: 255, y: 282, floor: 1 },
  ]);
  // The first cell is (6, 1) steps from the rounded pin but only 2.77 m away.
  const pin = { group: "e123", floor: 1, x: 247.24, y: 281.74 };
  for (const p of path(pin))
    assert.ok(Math.hypot(p.x - pin.x, p.y - pin.y) > 3.25);
  // A half-step tie can put a cell seven indices away at exactly 3.25 m.
  assert.notDeepEqual(path({ ...pin, x: 258.25, y: 282 }), direct);
  assert.deepEqual(path({ ...pin, x: 258.26, y: 282 }), direct);
  assert.deepEqual(path(), direct);
});
