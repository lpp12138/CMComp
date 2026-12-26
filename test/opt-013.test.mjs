import test from "node:test";
import assert from "node:assert/strict";
import { draw } from "../src/draw.js";
import { renderMap } from "../src/mapExport.js";

const order = [1, 2, 1].map((floor, i) => ({
  floor,
  x: -1040 + 40 * i,
  y: -1000,
}));
const route = {
  order,
  legs: order.slice(1).map((b, i) => ({ a: order[i], b, edges: [] })),
};

test("map and export number destinations by leg, preserving numbers across floors", async (t) => {
  const labels = [];
  const context = new Proxy(
    {
      measureText: () => ({ width: 10 }),
      fillText: (text, x) => labels.push([text, x]),
    },
    { get: (obj, key) => obj[key] ?? (() => {}) },
  );
  const canvas = { getContext: () => context };
  globalThis.Path2D = class {};
  globalThis.document = { createElement: () => canvas };
  t.after(() => {
    delete globalThis.Path2D;
    delete globalThis.document;
  });
  const options = {
    route,
    enabled: [],
    marked: new Map(),
    tables: [],
    pixelRatio: 1,
    tr: (text) => (text === "起点" ? "Start" : text),
    size: { w: 850, h: 850 },
  };
  for (const [floor, layers, expected] of [
    [
      1,
      { stops: true },
      [
        ["Start", -1040],
        ["2", -960],
      ],
    ],
    [2, { stops: true }, [["1", -1000]]],
    [1, { next: true }, []],
    [2, { next: true }, [["1", -1000]]],
    [2, {}, []],
  ]) {
    const data = { ...options, floor, layers };
    draw(canvas, { ...data, camera: { floor, x: -1000, y: -1000, k: 8.5 } });
    assert.deepEqual(labels.splice(0), expected);
    await renderMap(data, { x: -1050, y: -1050, w: 100, h: 100 }, 850, {
      preview: true,
    });
    assert.deepEqual(labels.splice(0), expected);
  }
});
