import { Delaunay } from "d3-delaunay";
import { available, plans } from "./layout.js";
import { desks, hallBoxes } from "./venueData.js";
import { genreAt, genreColor } from "./venueGenres.js";

// C109 publishes booth assignments. Extend them to aisle midlines for
// display only. Always use the whole hall so panning never shifts a border.
const cache = new Map();
export function genreAreas(group, day) {
  const plan = plans[group];
  if (!plan) return;
  const key = day + group;
  if (cache.has(key)) return cache.get(key);
  const box = hallBoxes[group];
  const sites = [];
  const mask = new Path2D();
  for (const cell of plan.tables) {
    if (!available(cell, day)) continue;
    const { x, y, w } = desks.get(cell.code);
    const a = genreAt(day, cell, "a"),
      b = genreAt(day, cell, "b");
    if (!a || !b) continue;
    // Do not extrapolate into large lobbies or into unused exhibition space.
    const reach = w * 3.25;
    mask.rect(x - reach, y - reach, reach * 2, reach * 2);
    if (a === b) sites.push({ x, y, name: a });
    else sites.push({ x: x - w / 4, y, name: a }, { x: x + w / 4, y, name: b });
  }
  const voronoi = Delaunay.from(
    sites,
    (p) => p.x,
    (p) => p.y,
  ).voronoi([box.x, box.y, box.x + box.w, box.y + box.h]);
  const areas = new Map();
  for (const [i, { name }] of sites.entries()) {
    if (!areas.has(name)) areas.set(name, new Path2D());
    voronoi.renderCell(i, areas.get(name));
  }
  const result = { areas, mask };
  cache.set(key, result);
  return result;
}
export function paintGenreAreas(c, group, day, k) {
  const layer = genreAreas(group, day);
  if (!layer) return;
  c.save();
  c.clip(layer.mask);
  c.lineWidth = 0.75 / k;
  for (const [name, path] of layer.areas) {
    c.fillStyle = c.strokeStyle = genreColor(name);
    c.fill(path);
    c.stroke(path);
  }
  c.restore();
}
