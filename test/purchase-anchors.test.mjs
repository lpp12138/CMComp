import { test } from "node:test";
import assert from "node:assert/strict";
import { purchaseAnchors } from "../src/purchaseAnchors.js";

test("desk labels separate sides, combine identical requests and exclude filtered booths", () => {
  const data = {
    camera: { x: 0, y: 0, k: 10 },
    size: { w: 400, h: 200 },
    layers: { colors: true },
    tables: [{ x: 0, y: 0, w: 4, h: 4, code: "ケ54", cell: {} }],
    marked: new Map([
      [
        "ケ54",
        [
          { id: "b", color: 5, space: "ケ54b", day: 1 },
          { id: "a", space: "ケ54a", day: 1 },
        ],
      ],
    ]),
    rows: [
      { boothId: "a", name: "本", quantity: 2 },
      { boothId: "a", name: "本", quantity: 1 },
      { boothId: "b", name: "本", bundle: "特典", quantity: 1 },
      { boothId: "other", name: "別", quantity: 9 },
    ],
  };
  assert.deepEqual(purchaseAnchors(data), [
    {
      id: "a",
      color: "#695ddf",
      x: 190,
      y: 100,
      halfW: 10,
      halfH: 20,
      title: "ケ54a",
      lines: ["本 ×3"],
    },
    {
      id: "b",
      color: "#00afad",
      x: 210,
      y: 100,
      halfW: 10,
      halfH: 20,
      title: "ケ54b",
      lines: ["本 · 特典 ×1"],
    },
  ]);
  assert.deepEqual(
    purchaseAnchors({ ...data, camera: { ...data.camera, x: 60 } }),
    [],
  );
});
