import { available } from "./layout.js";
import { desks, visibleTables } from "./venueData.js";

// Printed coordinates are rounded, even within one uninterrupted row.
const tolerance = 0.03;
const floors = new Map();

function grid(floor) {
  if (floors.has(floor)) return floors.get(floor);
  const cells = Array.from(desks.values())
    .filter((p) => p.floor === floor)
    .sort((a, b) => a.x - b.x)
    .map((desk) => ({ desk }));
  // Only join aligned, edge-sharing desks. A letter can span several
  // separate islands, and the East 7 plan runs in reverse.
  for (let i = 0; i < cells.length; i++) {
    const a = cells[i],
      p = a.desk;
    if (p.cell.corporate) continue;
    for (let j = i + 1; j < cells.length; j++) {
      const b = cells[j],
        q = b.desk;
      const dx = (q.x - p.x) / p.w,
        dy = (q.y - p.y) / p.h;
      if (dx > 1 + tolerance) break;
      if (q.group !== p.group) continue;
      if (Math.abs(dx - 1) < tolerance && Math.abs(dy) < tolerance) a.right = b;
      if (dx < tolerance && Math.abs(Math.abs(dy) - 1) < tolerance) {
        if (dy > 0) a.below = b;
        else b.below = a;
      }
    }
  }
  floors.set(floor, cells);
  return cells;
}

function islandBoxes(hidden) {
  // Merge rows first, then stack equal spans. This leaves holes for
  // detailed booths, missing spaces and aisles even inside a partial island.
  const rows = new Map();
  for (const start of hidden) {
    let end = start;
    while (hidden.delete(end.right)) end = end.right;
    rows.set(start, end);
  }
  const continuations = new Set();
  for (const [start, end] of rows)
    if (end.below && rows.get(start.below) === end.below)
      continuations.add(start.below);
  const boxes = [];
  for (const [start, end] of rows) {
    if (continuations.has(start)) continue;
    let last = end;
    for (let next = start.below; continuations.has(next); next = next.below)
      last = last.below;
    const p = start.desk,
      q = last.desk;
    boxes.push({
      x: p.x - p.w / 2,
      y: p.y - p.h / 2,
      w: q.x - p.x + p.w,
      h: q.y - p.y + p.h,
    });
  }
  return boxes;
}

export function islandView(day, floor, marked, radius = 1) {
  const codes = new Set();
  for (const [code, rows] of marked) {
    const p = desks.get(code);
    if (!p || p.floor !== floor || p.cell.corporate || !available(p.cell, day))
      continue;
    if (!rows.some((b) => !b.catalog || b.marked || b.hasItems || b.team))
      continue;
    codes.add(code);
    if (!radius) continue;
    const reach = (radius + tolerance) * p.w;
    const area = { x: p.x - reach, y: p.y - reach, w: 2 * reach, h: 2 * reach };
    for (const q of visibleTables(floor, area, day)) {
      if (
        q.group === p.group &&
        Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)) <= reach
      )
        codes.add(q.code);
    }
  }
  const hidden = new Set();
  for (const entry of grid(floor)) {
    const p = entry.desk;
    if (p.cell.corporate) codes.add(p.code);
    else if (!codes.has(p.code) && available(p.cell, day)) hidden.add(entry);
  }
  return { codes, boxes: islandBoxes(hidden) };
}
