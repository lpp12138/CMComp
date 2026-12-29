import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutCards, overflowStrip } from "../src/liveCardLayout.js";

const card = { id: "a", x: 150, y: 150, halfW: 5, halfH: 5, bw: 105, bh: 54 };
const anchored = (id, x, y, left, top) => ({
  ...card,
  id,
  x,
  y,
  preferred: { left, top },
});

function validate({ placed, overflow }, cards, obstacles, width, height) {
  const all = (list) => list.map((c) => c.id).sort();
  assert.deepEqual(all([...placed, ...overflow]), all(cards));
  for (const c of placed) {
    const right = c.left + c.bw,
      bottom = c.top + c.bh;
    assert.ok(c.left >= 0 && c.top >= 0 && right <= width && bottom <= height);
    const [s, e] = c.line;
    assert.ok(
      Math.abs(s.x - c.x) <= c.halfW + 1e-6 &&
        Math.abs(s.y - c.y) <= c.halfH + 1e-6,
    );
    assert.ok(
      Math.abs(e.x - c.left) < 1e-6 ||
        Math.abs(e.x - right) < 1e-6 ||
        Math.abs(e.y - c.top) < 1e-6 ||
        Math.abs(e.y - bottom) < 1e-6,
    );
    for (const b of [...placed, ...obstacles]) {
      if (c === b) continue;
      assert.ok(
        c.left >= b.left + b.bw ||
          c.top >= b.top + b.bh ||
          right <= b.left ||
          bottom <= b.top,
      );
      if (b.line || b.blockLeaders) {
        for (let t = 0; t <= 1; t += 0.005) {
          const x = s.x + t * (e.x - s.x),
            y = s.y + t * (e.y - s.y);
          assert.ok(
            x < b.left || x > b.left + b.bw || y < b.top || y > b.top + b.bh,
          );
        }
      }
      if (!b.line) continue;
      // Solve the two parametric segment equations independently.
      const [p, q] = b.line;
      const dx = e.x - s.x,
        dy = e.y - s.y,
        ux = q.x - p.x,
        uy = q.y - p.y;
      const det = dx * uy - dy * ux;
      if (!det) continue;
      const t = ((p.x - s.x) * uy - (p.y - s.y) * ux) / det;
      const u = ((p.x - s.x) * dy - (p.y - s.y) * dx) / det;
      assert.ok(t <= 0 || u <= 0 || t >= 1 || u >= 1);
    }
  }
}

test("crowded mobile labels fan out without crossing or covering marked desks and controls", () => {
  const cards = Array.from({ length: 8 }, (_, i) => ({
    ...card,
    id: i,
    x: 180 + (i % 3) * 12,
    y: 340 + Math.floor(i / 3) * 12,
  }));
  const obstacles = [
    { left: 0, top: 0, bw: 390, bh: 50 },
    { left: 200, top: 180, bw: 65, bh: 65 },
  ];
  const result = layoutCards(cards, obstacles, 390, 700);
  assert.equal(result.overflow.length, 0);
  validate(result, cards, obstacles, 390, 700);
  assert.deepEqual(layoutCards(cards, obstacles, 390, 700), result);
});

test("manual positions follow the drag exactly unless a leader would cross or pierce another card", () => {
  const moved = { ...anchored("a", 40, 40, 240.25, 245.5), dragging: true };
  for (const conflict of [
    anchored("b", 340, 40, 10, 240),
    anchored("b", 260, 100, 130, 125),
    anchored("b", 380, 230, 15, 235),
  ]) {
    const cards = [conflict, moved];
    const result = layoutCards(cards, [], 390, 450);
    assert.equal(result.overflow.length, 0);
    const [a, b] = result.placed;
    assert.deepEqual([a.left, a.top], [240.25, 245.5]);
    assert.notDeepEqual([b.left, b.top], [b.preferred.left, b.preferred.top]);
    validate(result, cards, [], 390, 450);
  }
});

test("pending orders keep the only slot, dock and impossible cards stay in overflow", () => {
  const cards = [
    { ...card, id: "done", done: true, preferred: { left: 0, top: 0 } },
    { ...card, x: 60, y: 75 },
  ];
  const result = layoutCards(cards, [], 118, 100);
  assert.deepEqual(
    result.placed.map((c) => c.id),
    ["a"],
  );
  assert.equal(result.overflow[0], cards[0]);
  const obstacles = [{ left: 0, top: 90, bw: 360, bh: 80, blockLeaders: true }];
  const docked = layoutCards([card], obstacles, 360, 250);
  assert.deepEqual(docked.overflow, [card]);
  assert.deepEqual(
    layoutCards(cards, [], 65, 120).overflow.length,
    cards.length,
  );
});

test("panning keeps dragged cards inside the map and clears the dock", () => {
  const cards = [
    anchored("a", 150, 100, -30, 405),
    anchored("b", 50, 50, 350, 415),
  ];
  const obstacles = [
    { left: 0, top: 300, bw: 390, bh: 80, blockLeaders: true },
  ];
  const result = layoutCards(cards, obstacles, 390, 450);
  assert.equal(result.overflow.length, 0);
  validate(result, cards, obstacles, 390, 450);
});

test("overflow cards avoid the zoom controls, open sheet, and marked booths", () => {
  const sheet = { left: 0, top: 340, bw: 390, bh: 160, control: true };
  const controls = { left: 350, top: 210, bw: 40, bh: 120, control: true };
  const booth = { left: 145, top: 165, bw: 12, bh: 14 };
  const dock = overflowStrip([sheet, controls, booth], 390, 500);
  assert.ok(dock.top + dock.bh <= booth.top);
  assert.ok(dock.top >= 0);
  assert.equal(dock.blockLeaders, true);
  assert.equal(overflowStrip([], 390, 70).top, 0);
});
