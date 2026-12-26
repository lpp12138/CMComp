import assert from "node:assert/strict";
import test from "node:test";
import { areasFor, fixedArea, orientPage } from "../src/printDocument.js";
import { paperSizes, paperBox } from "../src/printPaper.js";
import { hallBoxes, desks } from "../src/venueData.js";
import { overviewMarks } from "../src/overviewMarks.js";
import { previewBooth } from "../src/deskHit.js";

test("each fixed hall fits all its desks without cropping at the maximum printable scale", () => {
  const areas = areasFor({ event: "C109", day: 1 });
  for (const area of ["view", "local", "custom"])
    assert.equal(fixedArea(area), false);
  for (const area of [
    ...Object.keys(hallBoxes),
    "floor1",
    "floor2",
    "floor3",
    "floor4",
  ]) {
    assert.ok(fixedArea(area));
    const { rect: r } = areas[area];
    for (const t of desks.values()) {
      if (t.group !== area) continue;
      assert.ok(
        t.x - t.w / 2 >= r.x &&
          t.x + t.w / 2 <= r.x + r.w &&
          t.y - t.h / 2 >= r.y &&
          t.y + t.h / 2 <= r.y + r.h,
        t.code,
      );
    }
    for (const paper of Object.keys(paperSizes)) {
      const wide = r.w > r.h;
      const { rect } = orientPage({ rect: r }, wide ? "wide" : "tall", paper);
      const { innerWidth, innerHeight } = paperBox(paper, wide);
      assert.ok(
        rect.x <= r.x + 1e-8 &&
          rect.y <= r.y + 1e-8 &&
          rect.x + rect.w >= r.x + r.w - 1e-8 &&
          rect.y + rect.h >= r.y + r.h - 1e-8,
      );
      assert.ok(
        Math.abs(
          innerWidth / rect.w - Math.min(innerWidth / r.w, innerHeight / r.h),
        ) < 1e-8,
      );
    }
  }
});
test("overview badges keep split desk favorites distinct, clickable and consistent at both resolutions", () => {
  const booths = ["a", "b"].map((id, i) => ({
    id,
    space: "ケ54" + id,
    day: 1,
    color: i ? 5 : 1,
  }));
  const marked = new Map([["ケ54", booths]]);
  const tables = [{ code: "ケ54", cell: {}, x: 0, y: 0, w: 1, h: 1 }];
  const layers = { colors: true, numbers: true, ab: true };
  const fills = [];
  const c = new Proxy(
    {
      measureText: () => ({ width: 72 }),
      fill() {
        fills.push(this.fillStyle);
      },
    },
    { get: (obj, k) => obj[k] ?? (() => {}) },
  );
  for (const unit of [1, 2]) {
    const size = { w: 2048 * unit, h: 1200 * unit };
    const camera = { x: 0, y: 0, k: 5 * unit };
    const tags = overviewMarks(c, { camera, size, tables, marked, layers });
    assert.deepEqual(fills.splice(0), ["#ed4048", "#00afad"]);
    assert.ok(tags[1].x - tags[0].x >= tags[0].w);
    const page = {
      tags,
      camera,
      size,
      tables,
      marked,
      layers,
      left: 0,
      top: 0,
      width: 1,
      height: 1,
    };
    for (const [i, t] of tags.entries())
      assert.equal(previewBooth([page], t.x / size.w, t.y / size.h), booths[i]);
    assert.equal(previewBooth([page], 0.5 + 1 / 2048, 0.5), booths[1]);
  }
});
