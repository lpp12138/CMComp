import names from "./genres.json" with { type: "json" };
import ranges from "./genreRanges.json" with { type: "json" };
import { locate } from "./layout.js";

// C109 day + printed block -> runs of [inclusive end side, genre code].
// 01a is offset 0, 01b is 1. Zero marks an unassigned range.
const index = new Map();
// A pan changes which desks count, but their labels are fixed for the day.
const singles = new Map(
  Object.values(names).map((name) => [name, Object.freeze([name])]),
);
for (const [key, runs] of Object.entries(ranges)) {
  const sides = [];
  for (const [end, code] of runs)
    while (sides.length <= end) sides.push(names[code]);
  const labels = [];
  for (let i = 0; i < sides.length; i += 2) {
    const a = sides[i],
      b = sides[i + 1];
    labels.push(
      a && b && a !== b ? Object.freeze([a, b]) : singles.get(a || b),
    );
  }
  index.set(key, { sides, labels });
}
export function genreAt(day, cell, side = cell?.side) {
  if (!cell || cell.corporate) return;
  const offset = 2 * (cell.n - 1) + Number(side === "b");
  return index.get(day + cell.block)?.sides[offset];
}
export function boothGenre(b) {
  return (
    (Object.hasOwn(names, b.genre) && names[b.genre]) ||
    b.genre ||
    (Object.hasOwn(names, b.rawRow?.[9]) && names[b.rawRow?.[9]]) ||
    genreAt(b.day, locate(b))
  );
}

const hues = new Map(
  Object.values(names).map((name, i) => [
    name,
    Math.round((i * 137.508 + 173) % 360),
  ]),
);
export function genreColor(name) {
  const hue = hues.get(name) ?? (name.codePointAt(0) * 37) % 360;
  return `hsl(${hue} 66% 77%)`;
}

export function genreLayer(day, tables) {
  const byDesk = new Map(),
    counts = new Map();
  for (const { code, cell } of tables) {
    if (cell.corporate) continue;
    const labels = index.get(day + cell.block)?.labels[cell.n - 1];
    if (!labels) continue;
    byDesk.set(code, labels);
    for (const label of labels) counts.set(label, (counts.get(label) || 0) + 1);
  }
  return {
    byDesk,
    legend: [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a)),
  };
}
