import assert from "node:assert/strict";
import test from "node:test";
import { exportFrame } from "../src/mapExport.js";
import {
  areasFor,
  newPage,
  orientPage,
  pageSource,
  splitPage,
} from "../src/printDocument.js";
import { pageRects } from "../src/printPlan.js";
import { purchaseAnchors } from "../src/purchaseAnchors.js";
import { visibleTables } from "../src/venueData.js";

for (const h of [120, 150]) {
  test(`100 × ${h} local map assigns the shared edge only to the right sheet`, () => {
    const pages = pageRects({
      rect: { x: 0, y: 0, w: 100, h },
      grid: { cols: 2, rows: 1 },
    });
    for (const interactive of [false, true]) {
      const marks = pages.map((rect) =>
        purchaseAnchors({
          ...exportFrame(rect, 0, 2048),
          rect,
          layers: {},
          interactive,
          rows: [{ boothId: "a", name: "book", quantity: 1 }],
          paper: { ratio: 100 / h, booths: [{ id: "a", x: 50, y: 50 }] },
        }),
      );
      assert.deepEqual(
        marks.map((m) => m.length),
        [0, 1],
      );
      assert.ok(marks[1][0].x >= 0 && marks[1][0].x < 1);
    }
  });
}

test("desk ownership uses the lower sheet at a horizontal split", () => {
  const pages = pageRects({
    rect: { x: 20, y: 10, w: 120, h: 100 },
    grid: { cols: 1, rows: 2 },
  });
  const marks = pages.map((rect) =>
    purchaseAnchors({
      ...exportFrame(rect, 1, 2048),
      rect,
      layers: {},
      tables: [{ code: "D", x: 80, y: 60, cell: {}, w: 1, h: 1 }],
      marked: new Map([["D", [{ id: "a" }]]]),
      rows: [{ boothId: "a", name: "book", quantity: 1 }],
    }),
  );
  assert.deepEqual(
    marks.map((m) => m.length),
    [0, 1],
  );
  assert.equal(marks[1][0].y, 0);
});

for (const interactive of [false, true]) {
  test(`reorienting a split hall keeps the crossing desk's ${interactive ? "HTML marker" : "purchase label"} on one sheet`, () => {
    const ctx = {
      event: "C109",
      day: 1,
      days: { 1: { booths: [], rows: [] } },
    };
    const page = orientPage(
      { ...newPage(1, "map", areasFor(ctx).e123), area: "e123" },
      "wide",
      "A4",
    );
    const tiles = pageRects({ rect: page.rect, grid: { cols: 2, rows: 1 } });
    const counts = tiles.map((piece) => {
      const tile = orientPage(splitPage(page, piece), "wide", "A4");
      const options = pageSource(tile, ctx).options;
      // The desk crosses the seam, but its center belongs to the right tile.
      const tables = visibleTables(tile.floor, options.clip, 1).filter(
        (t) => t.group === options.hall && t.code === "ト30",
      );
      assert.equal(tables.length, 1);
      return purchaseAnchors({
        ...options,
        ...exportFrame(tile.rect, tile.floor, tile.edge),
        rect: tile.rect,
        tables,
        interactive,
        marked: new Map([["ト30", [{ id: "a" }]]]),
        rows: [{ boothId: "a", name: "book", quantity: 1 }],
      }).length;
    });
    assert.deepEqual(counts, [0, 1]);
  });
}
