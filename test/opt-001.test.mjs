import test from "node:test";
import assert from "node:assert/strict";
import { desks } from "../src/venueData.js";
import { itinerary } from "../src/venueWalk.js";

const desk = (n) => desks.get("ア" + n);
function* permutations(points) {
  if (!points.length) yield [];
  for (const point of points)
    for (const tail of permutations(points.filter((other) => other !== point)))
      yield [point, ...tail];
}

test("small routes match exhaustive fixed-end aisle costs, including closures", () => {
  const start = desk(16), end = desk(18);
  const via = [17, 14, 20, 12].map(desk);
  for (const barriers of [[], [desk(15)]]) {
    const options = { start, end, barriers };
    const route = itinerary({ ...options, via });
    const candidates = Array.from(permutations(via), (points) =>
      itinerary({ ...options, via: points, mode: "manual" }),
    ).filter((item) => !item.failed);
    assert.ok(candidates.length);
    assert.equal(route.metres, Math.min(...candidates.map((item) => item.metres)));
    assert.equal(route.order[0], start);
    assert.equal(route.order.at(-1), end);
    assert.deepEqual(new Set(route.order.slice(1, -1)), new Set(via));
  }
});

test("larger route tiers preserve every stop and improve alternating visits", () => {
  for (const n of [11, 25, 41]) {
    const via = Array.from({ length: n }, (_, i) =>
      desk(i % 2 ? 55 - (i >> 1) : 11 + (i >> 1)));
    assert.ok(via.every(Boolean));
    const options = { start: desk(10), end: desk(56), via };
    const route = itinerary(options);
    assert.deepEqual(new Set(route.order.slice(1, -1)), new Set(via));
    assert.equal(route.order.length, n + 2);
    assert.ok(route.metres < itinerary({ ...options, mode: "manual" }).metres);
  }
});
