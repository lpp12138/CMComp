import "./company-fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  desks,
  basemap,
  miniPlans,
  toSite,
  hallBoxes,
  visibleTables,
  presets,
  preset,
  allKeys,
  stops,
  links,
} from "../src/venueData.js";
import { itinerary } from "../src/venueWalk.js";
import { available, mapPlans } from "../src/layout.js";

function fromSite({ group, x, y }) {
  const [x0, y0, w, h] = mapPlans[group].bounds;
  const box = hallBoxes[group],
    flip = group === "e7";
  const u = (x - box.x) / box.ratio,
    v = (y - box.y) / box.ratio;
  return { x: x0 + (flip ? w - u : u), y: y0 + (flip ? h - v : v) };
}

test("C109 atlas transforms round trip across floors, and queries cull unavailable desks", () => {
  const full = { x: 0, y: 0, w: 870, h: 560 };
  assert.equal(desks.size, 5610);
  for (const p of desks.values()) {
    const q = fromSite(p);
    assert.ok(
      Math.abs(q.x - p.cell.x) < 1e-6 && Math.abs(q.y - p.cell.y) < 1e-6,
    );
    assert.equal(p.floor, hallBoxes[p.group].floor);
  }
  for (const day of [1, 2, 3]) {
    const expected = [...desks.values()].filter((p) => available(p.cell, day));
    const visible = [1, 2, 3, 4].flatMap((f) => visibleTables(f, full, day));
    assert.deepEqual(
      new Set(visible.map((p) => p.code)),
      new Set(expected.map((p) => p.code)),
    );
    assert.equal(visible.length, expected.length);
  }
  const { x, y } = desks.get("1111");
  const rect = { x, y, w: 0.1, h: 0.1 };
  assert.ok(visibleTables(4, rect, 1).some((p) => p.code === "1111"));
  assert.ok(!visibleTables(1, rect, 1).some((p) => p.code === "1111"));
});

test("all six presets use registered, independent layer flags", () => {
  assert.deepEqual(Object.keys(presets), [
    "browse",
    "shopping",
    "team",
    "walk",
    "basic",
    "custom",
  ]);
  for (const [key, [, flags]] of Object.entries(presets)) {
    const layers = preset(key);
    assert.deepEqual(Object.keys(layers), allKeys);
    for (const id of flags.split(" ").filter(Boolean))
      assert.equal(layers[id], true, id);
  }
  assert.ok(
    preset("shopping").todo && preset("team").editor && preset("walk").lift,
  );
  assert.ok(!preset("basic").thumbnails);
});

test("all exhibition groups can be reached from the entrance without using steps or escalators", () => {
  assert.equal(links.length, new Set(links.map((l) => l.id)).size);
  for (const code of ["ア16", "M11", "あ28", "a10", "1111", "2243"]) {
    const end = desks.get(code);
    const route = itinerary({ start: stops.main, end, mode: "accessible" });
    assert.ok(route.metres > 0, code);
    const [{ edges }] = route.legs;
    assert.ok(edges.some((e) => e.kind === "lift"));
    assert.ok(edges.every((e) => !["escalator", "stairs"].includes(e.kind)));
    assert.equal(edges.at(-1).b.id, end.id);
  }
});

test("closures, exclusions and local obstruction pins affect routing independently of display layers", () => {
  const options = { start: stops.main, end: desks.get("ア16") };
  assert.ok(itinerary({ ...options, closed: ["bridge-main"] }).failed);
  assert.ok(itinerary({ ...options, avoid: ["e123"] }).failed);
  const base = itinerary(options);
  const { path } = base.legs[0].edges.at(-1);
  const rerouted = itinerary({
    ...options,
    barriers: [{ ...path[4], group: "e123", floor: 1 }],
  });
  assert.ok(rerouted.metres > 0);
  assert.notDeepEqual(rerouted.legs[0].edges.at(-1).path, path);
  assert.equal(itinerary(options).metres, base.metres);
});

test("short compares both aisle routes and priority survives duplicate desks", () => {
  const start = desks.get("ア16");
  const end = desks.get("ア18");
  const near = desks.get("ア17");
  const far = desks.get("ア14");
  const via = [near, far];
  const manual = (order) =>
    itinerary({ start, end, via: order, mode: "manual" }).metres;
  const short = itinerary({ start, end, via });
  assert.equal(short.metres, Math.min(manual(via), manual([far, near])));
  assert.deepEqual(short.order, [start, far, near, end]);
  const high = { ...far, id: "b:14", priority: 1 };
  const options = { start, end, via: [near, far, high] };
  assert.deepEqual(itinerary({ ...options, mode: "priority" }).order, [
    start, high, near, end,
  ]);
  assert.deepEqual(itinerary({ ...options, mode: "manual" }).order, [
    start, near, far, end,
  ]);
});

test("fixed endpoints and via suggestions across floors", () => {
  const start = desks.get("ア16"),
    end = desks.get("1111"),
    near = desks.get("ア17"),
    high = { ...desks.get("a10"), priority: 1 };
  const options = { start, end, via: [null, near, high, start, near, end] };
  assert.deepEqual(itinerary({ ...options, mode: "priority" }).order, [
    start,
    high,
    near,
    end,
  ]);
  for (const mode of ["short", "halls", "manual"])
    assert.deepEqual(itinerary({ ...options, mode }).order, [
      start,
      near,
      high,
      end,
    ]);
  assert.equal(itinerary({ start }), null);
});

test("unpublished layouts cannot route through an earlier event’s booths", () => {
  const base = { start: stops.main, detail: false };
  assert.ok(itinerary({ ...base, end: stops.wcSouth }).metres > 0);
  assert.ok(itinerary({ ...base, end: desks.get("1111") }).failed);
});

test("every mapped permanent facility connects to the main entrance on the published layout", () => {
  for (const end of Object.values(stops))
    assert.ok(!itinerary({ start: stops.main, end }).failed, end.id);
});

test("a closed hall gate cannot be bypassed by rasterising the same concourse", () => {
  const options = { start: stops.w1, end: stops.westLift };
  assert.ok(itinerary(options).metres > 0);
  assert.ok(itinerary({ ...options, closed: ["w1-westLift"] }).failed);
  assert.ok(itinerary({ ...options, barriers: [stops.w1] }).failed);
});

// The six hall footprints in the official vector plans contain line segments
// only. Test the actual exported paths, independent of canvas and the camera.
function inFootprint(d, x, y) {
  let winding = 0;
  for (const path of d.split("M").slice(1)) {
    const points = path
      .replaceAll("Z", "")
      .split("L")
      .map((pair) => pair.split(" ").map(Number));
    for (let i = 0; i < points.length; i++) {
      const [ax, ay] = points[i],
        [bx, by] = points[(i + 1) % points.length];
      if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay))
        winding += by > ay ? 1 : -1;
    }
  }
  return winding !== 0;
}
test("desk centres and corners register inside the six extracted Big Sight hall footprints", () => {
  const areas = {
    e123: "east",
    e7: "eastAnnex",
    w12: "west",
    s12: "south",
    w34: "westRoof",
    s34: "southRoof",
  };
  for (const [group, key] of Object.entries(areas)) {
    const p = basemap.find((p) => p.key === key);
    assert.equal(p.floor, hallBoxes[group].floor);
    assert.match(p.base, /^[MLZ0-9. -]+$/);
    for (const t of desks.values()) {
      if (t.group !== group) continue;
      for (const [u, v] of [
        [0, 0],
        [-1, 1],
        [-1, -1],
        [1, -1],
        [1, 1],
      ]) {
        assert.ok(
          inFootprint(p.base, t.x + t.w * 0.49 * u, t.y + t.h * 0.49 * v),
          t.code,
        );
      }
    }
  }
  // The lower right of printed East 7 is upper left on the site plan.
  const a = toSite("e7", 76, 101),
    b = toSite("e7", 817, 840);
  assert.ok(a.x > b.x && a.y > b.y);
});
test("every floor uses its official geometry in the minimap and the corridors follow their bends", () => {
  for (const floor of [1, 2, 3, 4]) {
    const sheets = miniPlans.filter((p) => p.floor === floor);
    assert.ok(sheets.some((p) => p.d.length > 200));
    for (const sheet of sheets)
      assert.equal(sheet.d, basemap.find((p) => p.key === sheet.key).base);
  }
  const bend = links.find((p) => p.id === "southPass-southHall");
  assert.ok(bend.path.length > 2);
  assert.ok(bend.metres > Math.hypot(bend.b.x - bend.a.x, bend.b.y - bend.a.y));
  assert.ok(
    itinerary({ start: bend.a, end: bend.b, barriers: [bend.path.at(-2)] })
      .failed,
  );
});

test("south food area and permanent restrooms remain reachable without desk data", () => {
  const route = itinerary({
    start: stops.sl3,
    end: stops.foodSouth,
    mode: "accessible",
    detail: false,
  });
  assert.ok(route.metres < 80);
  for (const end of Object.values(stops).filter((p) => p.kind === "wc"))
    assert.ok(
      !itinerary({ start: stops.main, end, detail: false }).failed,
      end.id,
    );
  const all = visibleTables(1, { x: -1e8, y: -1e8, w: 2e8, h: 2e8 }, 1);
  assert.equal(
    all.length,
    visibleTables(1, { x: 0, y: 0, w: 870, h: 560 }, 1).length,
  );
});
