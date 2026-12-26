import { test } from "node:test";
import assert from "node:assert/strict";
import { purchaseAnchors } from "../src/purchaseAnchors.js";

for (const interactive of [false, true]) {
  test(`separator in product name stays distinct from bundle (interactive=${interactive})`, () => {
    const item = { boothId: "a", price: 500 };
    const [anchor] = purchaseAnchors({
      camera: { x: 0, y: 0, k: 10 },
      size: { w: 400, h: 200 },
      layers: { purchases: true },
      paper: { ratio: 1, booths: [{ id: "a", x: 1, y: 1, team: true }] },
      interactive,
      rows: [
        { ...item, name: "本 · 特典", quantity: 2 },
        { ...item, name: "本", bundle: "特典", quantity: 4 },
        { ...item, name: "本 · 特典", bundle: "", quantity: 1 },
      ],
    });
    assert.equal(anchor.lines.length, 2);
    assert.ok(anchor.lines.some((line) => line.includes("×3")));
    assert.ok(anchor.lines.some((line) => line.includes("×4")));
  });
}
