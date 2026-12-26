import assert from "node:assert/strict";
import test from "node:test";
import { desks, stops } from "../src/venueData.js";
import { itinerary } from "../src/venueWalk.js";

test("cross-hall stops share search buffers while preserving standalone paths", () => {
  const via = ["ア16", "あ28", "ア18", "あ26", "ア14", "あ22"].map(
    (code) => desks.get(code),
  );
  assert.equal(new Set(via.map((p) => p.group)).size, 2);
  const order = [stops.main, ...via, stops.main];
  // Warm both hall grids and obtain an independent search for each leg.
  const isolated = order.slice(1).map((end, i) =>
    itinerary({ start: order[i], end }).legs[0],
  );
  const options = { start: stops.main, via, end: stops.main, mode: "manual" };
  const Ints = globalThis.Int32Array;
  let buffers = 0, route;
  try {
    globalThis.Int32Array = class extends Ints {
      constructor(size) {
        super(size);
        if (size > 10000) buffers++;
      }
    };
    route = itinerary(options);
  } finally {
    globalThis.Int32Array = Ints;
  }
  assert.deepEqual(route.legs, isolated);
  // At most one queue and one predecessor array per hall, independent of
  // the number of stops and candidate exit gates.
  assert.ok(buffers <= 4, `allocated ${buffers} large buffers`);
  const pin = isolated[0].edges.at(-1).path[4];
  const blocked = itinerary({
    ...options,
    barriers: [{ ...pin, group: via[0].group }],
  });
  assert.notDeepEqual(
    blocked.legs[0].edges.at(-1).path,
    isolated[0].edges.at(-1).path,
  );
  assert.deepEqual(itinerary(options).legs, isolated);
});
