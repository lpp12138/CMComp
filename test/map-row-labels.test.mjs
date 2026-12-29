import test from "node:test";
import assert from "node:assert/strict";
import { draw } from "../src/draw.js";
import { desks } from "../src/venueData.js";

test("row letters flank each straight aisle even when filtered desks are off-screen", (t) => {
  globalThis.Path2D = class {};
  t.after(() => delete globalThis.Path2D);
  function render(day, k, zones = true) {
    const labels = new Map();
    const context = new Proxy(
      {
        fillText(block, x, y) {
          if (!labels.has(block)) labels.set(block, []);
          labels.get(block).push({ x, y });
        },
      },
      { get: (obj, key) => obj[key] ?? (() => {}) },
    );
    draw(
      { getContext: () => context },
      {
        day,
        camera: { floor: 1, x: 435, y: 280, k },
        size: { w: 870 * k, h: 560 * k },
        pixelRatio: 1,
        layers: { zones },
        detail: true,
        tables: [],
      },
    );
    return labels;
  }

  const labels = render(1, 10);
  for (const [block, axis] of [
    ["ト", "y"],
    ["ノ", "y"],
    ["D", "y"],
    ["き", "y"],
    ["b", "x"],
  ]) {
    const row = [...desks.values()].filter((p) => p.cell.block === block);
    const positions = row.map((p) => p[axis]);
    const ends = labels
      .get(block)
      .map((p) => p[axis])
      .sort((a, b) => a - b);
    assert.equal(ends.length, 3, block);
    assert.ok(ends[0] < Math.min(...positions) - row[0].w / 2, block);
    assert.ok(ends[2] > Math.max(...positions) + row[0].w / 2, block);
  }
  // N already has an end label in the original plan. ア wraps the perimeter.
  assert.equal(labels.get("N").length, 2);
  assert.equal(labels.get("ア").length, 3);
  assert.equal(render(1, 2.5).get("ト").length, 1);
  assert.equal(render(1, 10, false).size, 0);
  assert.ok(!render(2, 10).has("き"));
  assert.ok(!render(3, 10).has("イ"));
});
