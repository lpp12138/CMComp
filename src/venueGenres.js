import names from "./genres.json" with { type: "json" };
import ranges from "./genreRanges.json" with { type: "json" };
import { locate } from "./layout.js";

// C109 day + printed block -> runs of [inclusive end side, genre code].
// 01a is offset 0, 01b is 1. Zero marks an unassigned range.
const index = new Map();
for (const [key, runs] of Object.entries(ranges)) {
  const sides = [];
  for (const [end, code] of runs)
    while (sides.length <= end) sides.push(names[code]);
  index.set(key, sides);
}
export function genreAt(day, cell, side = cell?.side) {
  if (!cell || cell.corporate) return;
  return index.get(day + cell.block)?.[2 * (cell.n - 1) + Number(side === "b")];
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
    const sides = [genreAt(day, cell, "a"), genreAt(day, cell, "b")];
    const labels = [...new Set(sides.filter(Boolean))];
    if (!labels.length) continue;
    byDesk.set(code, labels);
    for (const label of labels) counts.set(label, (counts.get(label) || 0) + 1);
  }
  return {
    byDesk,
    legend: [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a)),
  };
}
