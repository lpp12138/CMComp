import { markColor } from "./markColor.js";
import { isPrintMark } from "./printMarks.js";
import { deskSlots } from "./deskSlots.js";
// Keep separate a/b shopping lists even though they share a desk code.
export function purchaseAnchors({
  camera,
  size,
  tables,
  marked,
  layers,
  rows,
  paper,
  interactive = false,
}) {
  const byId = new Map();
  for (const row of rows) {
    if (!byId.has(row.boothId)) byId.set(row.boothId, new Map());
    const items = byId.get(row.boothId);
    const label = [row.name, row.bundle].filter(Boolean).join(" · ");
    items.set(label, (items.get(label) || 0) + row.quantity);
  }
  const anchors = [];
  function add(b, x, y, w = 0, h = 0) {
    const items = byId.get(b.id);
    if (interactive ? !isPrintMark(b) : !items) return;
    x = (x - camera.x) * camera.k + size.w / 2;
    y = (y - camera.y) * camera.k + size.h / 2;
    if (x < 0 || x >= size.w || y < 0 || y >= size.h) return;
    const lines = items
      ? Array.from(items, ([name, n]) => name + " ×" + n)
      : [];
    if (interactive) {
      const name = (b.corporate ? layers.companyNames : layers.names) && b.name;
      anchors.push({
        color: markColor(b, layers),
        x,
        y,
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
      color: markColor(b, layers),
      x,
      y,
      halfW: (w * camera.k) / 2,
      halfH: (h * camera.k) / 2,
      title: b.space || b.name,
      lines,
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
