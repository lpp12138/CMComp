import test from "node:test";
import assert from "node:assert/strict";
import { desks } from "../src/venueData.js";
import { itinerary } from "../src/venueWalk.js";

test("halls saves the nearer destination hall for last when visiting three halls", () => {
  const start = desks.get("M11");
  const near = desks.get("ア16");
  const far = desks.get("あ28");
  const end = desks.get("ア17");
  const options = { start, via: [near, far], end, day: 1 };
  const route = itinerary({ ...options, mode: "halls" });
  assert.ok(!route.failed);
  assert.deepEqual(
    route.order.map((p) => p.code),
    ["M11", "あ28", "ア16", "ア17"],
  );
  assert.deepEqual(
    route.legs.map(({ a, b }) => [a.group, b.group]),
    [
      ["e7", "w12"],
      ["w12", "e123"],
      ["e123", "e123"],
    ],
  );
  for (const { a, b, edges, metres } of route.legs) {
    assert.ok(metres > 0);
    assert.equal(edges[0].a.id, a.id);
    assert.equal(edges.at(-1).b.id, b.id);
  }
  const manual = itinerary({ ...options, mode: "manual" });
  assert.deepEqual(manual.order, [start, near, far, end]);
  assert.ok(route.metres < manual.metres);
});
