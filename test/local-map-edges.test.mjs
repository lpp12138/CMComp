import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";
import { exportFrame } from "../src/mapExport.js";
import { pageRects } from "../src/printPlan.js";
import { purchaseAnchors } from "../src/purchaseAnchors.js";

test("local map edges and corners belong to exactly one tile, including padded margins", () => {
  const rects = pageRects({
    rect: { x: 0, y: 0, w: 150, h: 180 },
    grid: { cols: 3, rows: 3 },
  });
  const booths = [
    { id: "origin", x: 0, y: 0 },
    { id: "seam", x: 50, y: 50 },
    { id: "right", x: 100, y: 10 },
    { id: "bottom", x: 10, y: 100 },
    { id: "corner", x: 100, y: 100 },
  ];
  for (const interactive of [false, true]) {
    const tiles = rects.map((rect) =>
      purchaseAnchors({
        ...exportFrame(rect, 0, 2048),
        rect,
        interactive,
        layers: { numbers: true },
        rows: booths.map((b) => ({ boothId: b.id, name: "book", quantity: 1 })),
        paper: {
          ratio: 100 / 120,
          booths: booths.map((b) => ({ ...b, space: b.id })),
        },
      }).map((mark) => mark.title),
    );
    assert.deepEqual(tiles, [
      ["origin"],
      ["right"],
      [],
      ["bottom"],
      ["seam", "corner"],
      [],
      [],
      [],
      [],
    ]);
  }
});

test("local captions, purchase cards and HTML pins share tile ownership after canvas rounding", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const [bundle] = await build({
    configFile: false,
    logLevel: "error",
    build: {
      write: false,
      lib: { entry: "src/mapExport.js", formats: ["iife"], name: "mapTest" },
    },
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  await page.addScriptTag({ content: bundle.output[0].code });
  for (const h of [120, 150]) {
    const tiles = pageRects({
      rect: { x: 0, y: 0, w: 100, h },
      grid: { cols: 2, rows: 1 },
    });
    const result = await page.evaluate(
      async ({ tiles, h }) => {
        const image = new Image();
        image.src = document.createElement("canvas").toDataURL();
        const booths = [
          { id: "a", space: "A", x: 50, y: 50 },
          { id: "b", space: "B", x: 100, y: 100 },
        ];
        const options = {
          floor: 0,
          enabled: [],
          layers: { numbers: true, purchases: true },
          paper: { image, ratio: 100 / h, booths },
          rows: booths.map((b) => ({
            boothId: b.id,
            name: "book",
            quantity: 1,
          })),
        };
        const output = [];
        for (const rect of tiles) {
          const r = await mapTest.renderMap(options, rect, 2048, {
            preview: true,
            interactive: true,
          });
          output.push([
            r.hit.tags.map((t) => t.booth.space),
            r.cards.map((c) => c.title),
            r.marks.map((m) => m.title),
          ]);
        }
        return output;
      },
      { tiles, h },
    );
    assert.deepEqual(result, [
      [[], [], []],
      [
        ["A", "B"],
        ["A", "B"],
        ["A", "B"],
      ],
    ]);
  }
});
