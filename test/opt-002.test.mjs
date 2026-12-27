import "./company-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { boothPoint, desks } from "../src/venueData.js";
import { itinerary } from "../src/venueWalk.js";

const start = desks.get("ア16");
const near = desks.get("ア17");
const far = desks.get("ア20");
const end = desks.get("ア21");
const high = boothPoint({
  id: 20, hall: far.cell.hall, space: "ア20b", name: "B", priority: 1,
});

function checkRoute(mode, via, first, second) {
  const route = itinerary({ start, end, day: 1, mode, via });
  const ids = [start.id, first.id, second.id, end.id];
  assert.deepEqual(route.order.map(p => p.id), ids);
  assert.deepEqual(route.legs.map(({ a, b }) => [a.id, b.id]), [
    [ids[0], ids[1]], [ids[1], ids[2]], [ids[2], ids[3]],
  ]);
}

test("priority visits ア20 before ア17 only when a shared stop has priority", () => {
  assert.equal(high.code, far.code);
  checkRoute("priority", [near, far], near, far);
  for (const via of [[near, far, high], [near, high, far], [far, near, high]]) {
    checkRoute("priority", via, high, near);
  }
});

test("manual keeps the first desk occurrence after switching out of priority", () => {
  for (const via of [[near, far, high], [near, high, far], [far, near, high]]) {
    const [first, second] = via;
    checkRoute("priority", via, high, near);
    checkRoute("manual", via, first, second);
  }
});

test("team route ranks numbered priorities before distance and keeps the highest on a shared desk", () => {
  const lower = { ...near, priority: 6 };
  const middle = { ...far, priority: 3 };
  checkRoute("priority", [lower, middle], middle, lower);
  checkRoute("priority", [lower, middle, high], high, lower);
});
