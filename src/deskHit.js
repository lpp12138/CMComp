import { deskSlots } from "./deskSlots.js";

// The caller provides the visible desks for this day, floor and island mode.
export function deskHit(tables, marked, layers, x, y) {
  const p = tables.find(
    (t) =>
      (!t.cell.corporate || layers.companies) &&
      Math.abs(t.x - x) <= t.w / 2 &&
      Math.abs(t.y - y) <= t.h / 2,
  );
  if (!p) return null;
  const list = marked.get(p.code) || [];
  const slots = !p.cell.corporate && deskSlots(list);
  const index = x > p.x ? 1 : 0;
  const b = slots ? slots[index] : list.length === 1 ? list[0] : null;
  return { p, slots, index, b };
}

// Translate the displayed page through any letterbox and purchase-label gutter
// before looking up the same world coordinate the venue map would receive.
export function previewBooth(pages, u, v) {
  const page = pages.find(
    (p) =>
      u >= p.left && v >= p.top && u < p.left + p.width && v < p.top + p.height,
  );
  if (!page) return;
  const { camera, size, tables, marked, layers, tags } = page;
  const x = ((u - page.left) * size.w) / page.width,
    y = ((v - page.top) * size.h) / page.height;
  const tag = tags?.find(
    (t) => Math.abs(x - t.x) <= t.w / 2 && Math.abs(y - t.y) <= (t.h ?? 26) / 2,
  );
  if (tag) return tag.booth;
  return deskHit(
    tables,
    marked,
    layers,
    camera.x + (x - size.w / 2) / camera.k,
    camera.y + (y - size.h / 2) / camera.k,
  )?.b;
}
