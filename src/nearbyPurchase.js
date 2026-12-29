import { deskSlots, sidePoint } from "./deskSlots.js";

// A shortcut from the map centre or the open desk, not a walking route.
// Prefer the current hall and floor over a visually closer desk upstairs.
export function nearbyPurchase(pending, marked, origin) {
  let best,
    rank = Infinity,
    distance = Infinity;
  for (const point of pending) {
    const group =
      point.floor !== origin.floor ? 2 : point.group === origin.group ? 0 : 1;
    const d = (point.x - origin.x) ** 2 + (point.y - origin.y) ** 2;
    if (group > rank || (group === rank && d >= distance)) continue;

    const slots = deskSlots(marked.get(point.code) || []);
    const index = slots?.findIndex((b) => b && "b:" + b.id === point.id);
    const side = index === 0 ? "a" : index === 1 ? "b" : "";
    // An unsplit desk already shows all its circles.
    if (
      origin.code === point.code &&
      (!origin.side || !side || origin.side === side)
    )
      continue;
    rank = group;
    distance = d;
    best = side ? { ...sidePoint(point, side), name: point.name } : point;
  }
  return best;
}
