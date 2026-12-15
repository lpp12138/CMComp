import { locate } from "./layout.js";

// The Web export sometimes omits the first suffix. Only infer it when
// there is an explicit b partner. A double cut stays one selectable circle.
export function deskSlots(rows) {
  if (!rows.length || rows.length > 2) return null;
  const slots = [null, null];
  for (const row of rows) {
    const side = locate(row)?.side;
    if (side === "ab" || row.secondThumbnailUrl) return null;
    if (
      !side &&
      (rows.length === 1 || !rows.some((b) => locate(b)?.side === "b"))
    )
      return null;
    const index = side === "b" ? 1 : 0;
    if (slots[index]) return null;
    slots[index] = row;
  }
  return slots;
}

export function sidePoint(p, side) {
  if (side !== "a" && side !== "b") return p;
  return {
    ...p,
    side,
    cell: { ...p.cell, side },
    name: p.cell.hall + " " + p.code + side,
  };
}
