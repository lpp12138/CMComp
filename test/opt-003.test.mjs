import test from "node:test";
import assert from "node:assert/strict";
import { boothPoint, desks } from "../src/venueData.js";
import { itinerary } from "../src/venueWalk.js";

const start = desks.get("ア16");
const end = desks.get("ア21");
const near = desks.get("ア17");
const [a, b] = ["a", "b"].map((side) =>
  Object.freeze(
    boothPoint({
      id: side,
      day: 1,
      hall: "東",
      space: "ア20" + side,
      name: "Circle " + side,
      priority: Number(side === "b"),
    }),
  ),
);

test("both booth names survive a single desk visit in either input order", () => {
  for (const [first, second] of [
    [a, b],
    [b, a],
  ]) {
    for (const mode of ["short", "priority", "manual", "halls", "accessible"]) {
      const route = itinerary({
        start,
        end,
        mode,
        via: [near, first, second, first],
      });
      assert.equal(route.legs.length, 3);
      const visits = route.order.filter((p) => p.code === first.code);
      assert.equal(visits.length, 1);
      assert.deepEqual(visits[0].names, [first.name, second.name]);
      assert.equal(visits[0].id, mode === "priority" ? b.id : first.id);
      if (mode === "priority") assert.equal(route.legs[0].b, visits[0]);
      if (mode === "manual") assert.equal(route.legs[1].b, visits[0]);
    }
  }
});

test("a booth sharing an endpoint adds its name without moving the endpoint", () => {
  for (const [from, to, index] of [
    [a, end, 0],
    [start, a, 1],
  ]) {
    const route = itinerary({
      start: from,
      end: to,
      mode: "priority",
      via: [b, a],
    });
    assert.equal(route.legs.length, 1);
    assert.equal(route.order[index].id, a.id);
    assert.deepEqual(route.order[index].names, [a.name, b.name]);
  }
});
