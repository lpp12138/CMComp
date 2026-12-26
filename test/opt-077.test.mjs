import assert from "node:assert/strict";
import test from "node:test";
import { purchaseAnchors } from "../src/purchaseAnchors.js";

for (const interactive of [false, true]) {
  function lines(rows) {
    return purchaseAnchors({
      camera: { x: 50, y: 50, k: 1 },
      size: { w: 100, h: 100 },
      paper: { ratio: 1, booths: [{ id: "a", x: 50, y: 50 }] },
      layers: { purchases: true },
      interactive,
      rows: rows.map((row) => ({ boothId: "a", name: "本", ...row })),
    })[0].lines;
  }

  test(`077 separate prices and sum matching orders (interactive=${interactive})`, () => {
    assert.deepEqual(
      lines([
        { price: 500, quantity: 2 },
        { price: 1000, quantity: 1 },
        { price: 500, quantity: 3, bundle: "" },
        { price: 0, quantity: 4 },
        { quantity: 6 },
      ]),
      ["本 ×5", "本 ×1", "本 ×4", "本 ×6"],
    );
  });

  test(`118 label separators cannot merge bundles (interactive=${interactive})`, () => {
    assert.deepEqual(
      lines([
        { name: "本 · 特典", quantity: 2 },
        { bundle: "特典", quantity: 1 },
        { name: "本 · 特典", quantity: 3 },
      ]),
      ["本 · 特典 ×5", "本 · 特典 ×1"],
    );
  });
}
