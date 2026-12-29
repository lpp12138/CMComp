import assert from "node:assert/strict";
import test from "node:test";
import { draw } from "../src/draw.js";
import { mapProgress } from "../src/progress.js";
import { desks } from "../src/venueData.js";

test("compact map ticks follow item counts, retaining the team's manual status", () => {
  const row = { progress: "queued", hasItems: true, remaining: 0 };
  assert.equal(mapProgress(row), "bought");
  assert.equal(row.progress, "queued");
  assert.equal(mapProgress({ ...row, remaining: 1 }), "queued");
  assert.equal(
    mapProgress({ ...row, progress: "bought", remaining: 1 }),
    "pending",
  );
  assert.equal(mapProgress({ progress: "other", remaining: 0 }), "other");
});

test("overview ticks, faded split sides and corporate desks respect the progress layer", (t) => {
  globalThis.Path2D = class {};
  t.after(() => delete globalThis.Path2D);
  const desk = desks.get("ケ54");
  const a = { day: 1, space: "ケ54a", hasItems: true, remaining: 0 };
  const b = { ...a, space: "ケ54b", remaining: 1 };
  function render(rows, px, progress = true, corporate = false) {
    const ticks = [],
      fills = [];
    const context = new Proxy(
      {
        globalAlpha: 1,
        arc(x) {
          assert.equal(this.globalAlpha, 1);
          ticks.push(x);
        },
        fillRect() {
          fills.push([this.fillStyle, this.globalAlpha]);
        },
      },
      { get: (obj, key) => obj[key] ?? (() => {}) },
    );
    draw(
      { getContext: () => context },
      {
        camera: { ...desk, k: px / desk.w },
        size: { w: 320, h: 640 },
        pixelRatio: 2,
        detail: true,
        day: 1,
        marked: new Map([[desk.code, rows]]),
        layers: { progress, companies: true },
        tables: [{ ...desk, cell: { ...desk.cell, corporate } }],
      },
    );
    return { ticks, fills };
  }

  assert.deepEqual(render([a], 2).ticks, [desk.x]);
  // Below the split threshold the shared marker must not claim both sides are done.
  assert.deepEqual(render([a, b], 10).ticks, []);
  const split = render([a, b], 20);
  assert.deepEqual(split.ticks, [desk.x - desk.w / 4]);
  assert.deepEqual(split.fills.slice(-2), [
    ["#695ddf", 0.34],
    ["#695ddf", 1],
  ]);
  assert.equal(render([a], 10).fills.at(-1)[1], 0.34);
  assert.equal(render([a], 20, true, true).fills.at(-1)[1], 0.34);
  assert.equal(render([a], 50).fills.at(-2)[1], 0.34);
  assert.deepEqual(render([a], 20, true, true).ticks, [desk.x]);
  assert.deepEqual(render([a], 20, false).ticks, []);
  // At higher zoom a larger DOM badge takes over.
  assert.deepEqual(render([a], 50).ticks, []);
});
