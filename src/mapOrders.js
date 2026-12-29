import { hasThumbnail, officialId } from "./boothFields.js";
import { locate } from "./layout.js";
import { purchasedQuantity } from "./shopping.js";

// Only projections created here can route an edit back to the private store.
// This key cannot be supplied by a JSON team snapshot.
export const personalOrder = Symbol("personal map order");

// Only the live team map needs per-requester labels. Keep print/export
// aggregates independent of the private orders overlaid on that map.
export function mapPurchaseRows(booths, entries, members, privateLabel) {
  if (!booths.length) return [];
  const names = members && new Map(members.map((m) => [m.id, m.name]));
  const rows = [];
  for (const booth of booths) {
    for (const item of entries.get(booth.id) || []) {
      const { boothId, name, price, bundle, quantity } = item;
      const row = { boothId, name, price, bundle, quantity };
      if (names) {
        row.purchased = purchasedQuantity(item, booth);
        const personal = item[personalOrder];
        row.requesterKey = personal ? null : item.requesterId ?? "";
        row.requesterLabel = personal ? privateLabel : names.get(item.requesterId) || "?";
      }
      rows.push(row);
    }
  }
  return rows;
}

function side(row, point) {
  return hasThumbnail(row, true) ? "ab" : point.side || "a";
}

// A full desk can overlap either side. A and B never overlap each other.
// Keep ambiguous orders separate instead of assigning them to the first row.
export function mapTarget(rows, day) {
  const desks = new Map(), local = new Map(), companies = new Map();
  for (const row of rows) {
    if (row.day !== day) continue;
    if (row.mapOnly) local.set(row.localBoothId ?? row.id, row);
    if (row.corporate && row.boothId) companies.set(String(row.boothId), row);
    if (row.localBoothId) continue;
    const point = locate(row);
    if (!point) continue;
    if (!desks.has(point.code)) desks.set(point.code, []);
    desks.get(point.code).push({ row, side: side(row, point) });
  }
  return (booth, point = locate(booth)) => {
    if (booth.day !== day) return;
    const direct = local.get(booth.id) ||
      (booth.corporate && booth.boothId && companies.get(String(booth.boothId)));
    if (direct) return direct;
    const desk = point && desks.get(point.code);
    if (!desk) return;
    const requested = side(booth, point);
    const id = officialId(booth);
    const candidates = desk.filter(({ row, side }) =>
      (side === requested || side === "ab" || requested === "ab") &&
      (!id || !officialId(row) || id === officialId(row)) &&
      (!booth.boothId || !row.boothId || String(booth.boothId) === String(row.boothId)));
    if (candidates.length === 1) return candidates[0].row;
    const matches = candidates.filter(({ row }) =>
      id ? officialId(row) === id : booth.name && row.name === booth.name);
    if (matches.length === 1) return matches[0].row;
  };
}

// Keep the team's original IDs for navigation, labels and route stops. A
// private order contributes to the displayed desk, never to the team API.
export function overlayOrders(entries, team, displayed, personal, day) {
  if (!personal?.items?.length) return entries;
  const sources = new Map();
  for (const item of team.items)
    if (item.requesterId === team.me.id && item.sourceItem)
      sources.set(item.sourceItem, item.boothId);
  const orders = new Map();
  for (const item of personal.items) {
    if (!orders.has(item.boothId)) orders.set(item.boothId, []);
    orders.get(item.boothId).push(item);
  }
  if (!orders.size) return entries;

  const find = mapTarget(displayed, day);
  const result = new Map(entries);
  for (const booth of personal.booths) {
    if (booth.day !== day || !orders.has(booth.id)) continue;
    const target = find(booth);
    if (!target) continue;
    const privateItems = orders.get(booth.id).filter((item) => sources.get(item.id) !== target.id);
    if (!privateItems.length) continue;
    const rows = privateItems.map((item) => ({
      ...item,
      id: "personal-order:" + item.id,
      boothId: target.id,
      // A team-wide "bought" must never complete an unrelated private item.
      purchased: purchasedQuantity(item, booth),
      [personalOrder]: { item, booth },
    }));
    result.set(target.id, [...(result.get(target.id) || []), ...rows]);
  }
  return result;
}
