import assert from "node:assert/strict";
import test from "node:test";
import {
  areasFor,
  newPage,
  orientPage,
  pageSource,
  splitPage,
} from "../src/printDocument.js";
import { pageRects } from "../src/printPlan.js";
import { visibleTables } from "../src/venueData.js";

const ctx = { event: "C109", day: 1, days: { 1: { booths: [], rows: [] } } };
const west = areasFor(ctx).w12;

test("splitting a portrait West 1·2 page keeps adjacent South desks out of its margin", () => {
  const page = orientPage(
    { ...newPage(1, "map", west), area: "w12" },
    "tall",
    "A4",
  );
  const [top, bottom] = pageRects({
    rect: page.rect,
    grid: { cols: 1, rows: 2 },
  });
  assert.ok(visibleTables(1, top, 1).some((t) => t.group === "s12"));
  const first = splitPage(page, top);
  const { clip, hall } = pageSource(first, ctx).options;
  assert.equal(hall, "w12");
  const moved = { ...first, originalRect: { ...top, x: top.x + 20 } };
  assert.equal(pageSource(moved, ctx).options.clip, null);
  const reset = orientPage(
    { ...moved, originalRect: moved.base },
    "wide",
    "A4",
  );
  assert.deepEqual(pageSource(reset, ctx).options.clip, clip);
  assert.equal(clip.y, west.rect.y);
  assert.equal(clip.y + clip.h, bottom.y);
  const second = pageSource(splitPage(page, bottom), ctx).options;
  assert.equal(second.clip.y, bottom.y);
  assert.equal(second.clip.y + second.clip.h, west.rect.y + west.rect.h);
  const [left] = pageRects({ rect: top, grid: { cols: 2, rows: 1 } });
  const nested = pageSource(splitPage(first, left), ctx).options;
  assert.equal(nested.hall, hall);
  assert.deepEqual(nested.clip, { ...clip, w: clip.w / 2 });
});

test("splitting a free viewport does not lock its contents to a hall", () => {
  const page = newPage(1, "map", west);
  const [left] = pageRects({ rect: page.rect, grid: { cols: 2, rows: 1 } });
  const { clip, hall } = pageSource(splitPage(page, left), ctx).options;
  assert.equal(clip, null);
  assert.equal(hall, undefined);
});
