import test from "node:test";
import assert from "node:assert/strict";
import { visibleTables } from "../src/venueData.js";
import { genreAt, genreLayer } from "../src/venueGenres.js";

function reference(day, tables) {
  const byDesk = new Map();
  const counts = new Map();
  for (const { code, cell } of tables) {
    const labels = [
      ...new Set(
        ["a", "b"].map((side) => genreAt(day, cell, side)).filter(Boolean),
      ),
    ];
    if (!labels.length) continue;
    byDesk.set(code, labels);
    for (const label of labels) counts.set(label, (counts.get(label) || 0) + 1);
  }
  return {
    byDesk,
    legend: [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a)),
  };
}

test("panning, day changes and island filtering retain visible genre order", () => {
  for (const day of [1, 2, 3, 1]) {
    for (const [floor, x, y] of [
      [1, 218, 269],
      [1, 300, 260],
      [1, 630, 200],
    ]) {
      const tables = visibleTables(floor, { x, y, w: 160, h: 112 }, day);
      assert.ok(tables.length);
      tables.push({
        code: "991",
        cell: { ...tables[0].cell, corporate: true },
      });
      for (const view of [tables, tables.filter((_, i) => i % 5 === 0), []]) {
        assert.deepEqual(genreLayer(day, view), reference(day, view));
      }
    }
  }
});

test("overlapping views safely reuse immutable desk labels", () => {
  const tables = visibleTables(1, { x: 218, y: 269, w: 180, h: 120 }, 1);
  const first = genreLayer(1, tables);
  const second = genreLayer(1, tables.slice(1));
  assert.ok(second.byDesk.size);
  for (const [code, labels] of second.byDesk) {
    assert.equal(labels, first.byDesk.get(code));
    assert.ok(Object.isFrozen(labels));
  }
});
