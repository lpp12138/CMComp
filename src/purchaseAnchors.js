import { markColor } from "./markColor.js";
import { isPrintMark } from "./printMarks.js";
import { deskSlots } from "./deskSlots.js";

// Adjacent tiles can compute the same seam a few ulps apart. Give the
// seam to the next tile, except at the last valid local-map coordinate.
function owns(value, start, length, last) {
  const end = start + length;
  const tolerance =
    16 * Number.EPSILON * Math.max(1, Math.abs(start), Math.abs(end));
  return value === last
    ? value > start + tolerance && value <= end + tolerance
    : value >= start - tolerance && value < end - tolerance;
}

export function projectAnchor({ camera, size, rect, clip, paper }, x, y) {
  // Test ownership before pixel rounding. Reorienting a tile expands its
  // page but not its share of a fixed hall.
  for (const bounds of [rect, clip]) {
    if (!bounds) continue;
    if (
      !owns(x, bounds.x, bounds.w, paper ? 100 : undefined) ||
      !owns(y, bounds.y, bounds.h, paper ? 100 / paper.ratio : undefined)
    )
      return;
  }
  x = (x - camera.x) * camera.k + size.w / 2;
  y = (y - camera.y) * camera.k + size.h / 2;
  if (rect) {
    x = Math.max(0, Math.min(size.w - 0.5, x));
    y = Math.max(0, Math.min(size.h - 0.5, y));
  } else if (x < 0 || x >= size.w || y < 0 || y >= size.h) return;
  return { x, y };
}

// Group once per shopping list, independent of viewport changes.
export function indexPurchases(rows, live = false) {
  const byId = new Map();
  for (const row of rows) {
    if (!byId.has(row.boothId)) byId.set(row.boothId, new Map());
    const items = byId.get(row.boothId);
    const key = JSON.stringify([row.name, row.price, row.bundle || "", row.requesterKey]);
    const item = items.get(key);
    if (item) {
      item.quantity += row.quantity;
      if (live) item.purchased += row.purchased ?? 0;
    } else
      items.set(key, {
        label: [row.requesterLabel, row.name, row.bundle].filter(Boolean).join(" · "),
        quantity: row.quantity,
        ...(live && { purchased: row.purchased ?? 0 }),
      });
  }
  return byId;
}

// Purchases follow the active map area; the underlying canvas and checklist
// still use the full map/catalog. In the overview or aisle keep visible tables.
export function purchaseTablesForArea(tables, group, hall) {
  if (!group || group === "all") return tables;
  return tables.filter((t) => t.group === group && (!hall || t.cell.hall === hall));
}

// Keep separate a/b shopping lists even though they share a desk code.
export function purchaseAnchors({
  camera,
  size,
  rect,
  clip,
  tables,
  marked,
  layers,
  rows,
  byId = indexPurchases(rows),
  paper,
  interactive = false,
  live = false,
}) {
  const anchors = [];
  const frame = { camera, size, rect, clip, paper };
  function add(b, x, y, w = 0, h = 0) {
    const items = byId.get(b.id);
    if (interactive ? !isPrintMark(b) : !items) return;
    const point = projectAnchor(frame, x, y);
    if (!point) return;
    const lines = items && !live
      ? Array.from(
          items.values(),
          ({ label, quantity }) => label + " ×" + quantity,
        )
      : [];
    if (interactive) {
      const name = (b.corporate ? layers.companyNames : layers.names) && b.name;
      anchors.push({
        color: markColor(b, layers),
        ...point,
        title:
          [layers.numbers && b.space, name].filter(Boolean).join(" · ") || "●",
        lines: [
          ...(layers.purchases ? lines : []),
          layers.note && b.note,
          layers.qty && b.quantity > 0 && "×" + b.quantity,
        ].filter(Boolean),
      });
      return;
    }
    anchors.push({
      id: b.id,
      ...(live ? { items: [...items.values()] } : { lines }),
      color: markColor(b, layers),
      ...point,
      halfW: (w * camera.k) / 2,
      halfH: (h * camera.k) / 2,
      title: b.space || b.name,
    });
  }
  if (paper) {
    for (const b of paper.booths)
      if (b.x != null && b.y != null) add(b, b.x, b.y / paper.ratio);
  } else
    for (const p of tables) {
      if (p.cell.corporate && !layers.companies) continue;
      const group = marked.get(p.code) || [];
      const slots = !p.cell.corporate && deskSlots(group);
      if (slots)
        slots.forEach((b, i) => {
          if (b) add(b, p.x + ((i ? 1 : -1) * p.w) / 4, p.y, p.w / 2, p.h);
        });
      else for (const b of group) add(b, p.x, p.y, p.w, p.h);
    }
  return anchors;
}
