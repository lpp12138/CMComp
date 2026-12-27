import { purchaseKeys } from "./purchaseMatch.js";
import { eventKey } from "./events.js";
import { teamEndpoint } from "./teamEndpoint.js";

export function syncIdentity(event, root, token) {
  return JSON.stringify([event, teamEndpoint(root), token.slice(-16)]);
}

export function enablePersonalSync(event, root, token, enabled) {
  const key = eventKey("cmcomp.personalSync", event);
  if (enabled) localStorage[key] = syncIdentity(event, root, token);
  else localStorage.removeItem(key);
}

const index = (rows) => new Map(rows.map((row) => [row.id, row]));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const product = ({
  id,
  boothId,
  name,
  quantity,
  price,
  limit,
  bundle,
  purchased,
}) => ({
  id,
  boothId,
  name,
  quantity,
  price,
  ...(limit && { limit }),
  ...(bundle && { bundle }),
  ...(purchased != null && { purchased }),
});
const boothFields = ({
  id,
  name,
  day,
  hall,
  space,
  webId,
  sourceId,
  corporate,
  boothId,
}) => ({
  id,
  name,
  day,
  hall: hall || "",
  space: space || "",
  ...(webId && { webId }),
  ...(sourceId && { sourceId }),
  ...(corporate && { corporate, boothId }),
});

// Local catalog imports allocate their own IDs. Match to existing cards, but
// retain the server's booth ID on the wire so other devices keep their links.
export function mergePurchases(
  state,
  base,
  remote,
  identity,
  validBooth,
  validateItem,
  stateChoice,
) {
  if (
    !Number.isSafeInteger(remote.revision) ||
    remote.revision < 0 ||
    !Array.isArray(remote.items) ||
    !Array.isArray(remote.booths)
  )
    throw Error("个人清单同步失败");
  const local = index(state.booths),
    wire = new Map(),
    mapped = new Map();
  const lookup = new Map();
  const keys = (b) => purchaseKeys(b, identity);
  for (const b of state.booths) for (const k of keys(b)) lookup.set(k, b);
  for (const row of remote.booths) {
    const b = validBooth(boothFields(row));
    const found =
      local.get(b.id) ||
      keys(b)
        .map((k) => lookup.get(k))
        .find(Boolean);
    const id = found?.id || b.id;
    mapped.set(b.id, id);
    wire.set(id, boothFields(row));
    if (!found) local.set(id, b);
  }
  // After a server backup rollback, missing rows are not confirmed deletions.
  const before = index(
    base && base.revision <= remote.revision ? base.items : [],
  );
  const mine = index(
    state.items.map((item) =>
      product(
        item.purchased == null && local.get(item.boothId)?.progress === "bought"
          ? { ...item, purchased: item.quantity }
          : item,
      ),
    ),
  );
  const incoming = remote.items.map((i) => {
    const row = product({ ...i, boothId: mapped.get(i.boothId) });
    if (!row.boothId || typeof row.id !== "string" || !row.id)
      throw Error("个人清单同步失败");
    validateItem(row);
    return row;
  });
  // A restored server can reuse a revision from another backup. Treat it
  // as a fresh merge instead of interpreting missing rows as deletions.
  if (base?.revision === remote.revision && !equal(base.items, incoming))
    before.clear();
  const merged = index(incoming),
    mappedIncoming = new Set(merged.keys());
  // A write may have committed even if its receipt never reached this device.
  // Reconcile it only if that item actually appeared on the server.
  for (const item of base?.pending || [])
    if (merged.has(item.id) && !before.has(item.id)) before.set(item.id, item);
  if (merged.size !== incoming.length) throw Error("个人清单同步失败");
  // Only replay local edits since the last download. An unchanged offline
  // copy must never bring a remotely deleted item back.
  for (const id of new Set([...before.keys(), ...mine.keys()])) {
    const item = mine.get(id),
      previous = before.get(id),
      other = merged.get(id);
    if (equal(item, previous)) continue;
    if (!previous && other && !equal(item, other)) {
      // No common ancestor (for example, two copies of the same backup).
      // Neither device can tell which edit is newer.
      if (!stateChoice)
        throw Object.assign(Error("个人清单存在冲突"), {
          code: "PURCHASE_CONFLICT",
        });
      if (stateChoice === "server") continue;
    }
    if (!item) {
      merged.delete(id);
    } else if (previous && other) {
      // Preserve independently edited fields. Quantity and purchased form
      // a pair when concurrent edits would exceed the requested amount.
      const next = { ...other };
      for (const k of new Set([...Object.keys(item), ...Object.keys(previous)]))
        if (item[k] !== previous[k]) next[k] = item[k];
      if (next.purchased > next.quantity) {
        next.quantity = item.quantity;
        next.purchased = item.purchased;
      }
      merged.set(id, product(next));
    } else merged.set(id, item);
  }
  const items = [...merged.values()];
  const changed = !equal([...mine.values()], items);
  const booths = [];
  for (const id of new Set(items.map((i) => i.boothId))) {
    const b = local.get(id);
    if (!b) throw Error("个人清单同步失败");
    if (!wire.has(id)) wire.set(id, boothFields(b));
    booths.push(wire.get(id));
  }
  for (const record of [...booths, ...items]) {
    if (
      typeof record.id !== "string" ||
      !record.id ||
      record.id !== record.id.trim() ||
      Object.values(record).some(
        (value) => value != null && typeof value === "object",
      )
    )
      throw Error("个人清单同步失败");
  }
  if (changed) {
    const existing = index(state.booths);
    for (const id of new Set(items.map((i) => i.boothId))) {
      if (!existing.has(id)) state.booths.push(local.get(id));
    }
    const original = index(state.items);
    state.items = items.map((i) =>
      equal(mine.get(i.id), i)
        ? original.get(i.id)
        : {
            ...i,
            requesterId: "self",
            ...(i.purchased == null &&
              local.get(i.boothId)?.progress === "bought" && { purchased: 0 }),
          },
    );
  }
  return {
    changed,
    baseline: {
      revision: remote.revision,
      items: incoming,
      pending: items.filter((i) => !mappedIncoming.has(i.id)),
    },
    upload: equal(items, incoming)
      ? null
      : {
          revision: remote.revision,
          booths,
          items: items.map((i) => ({ ...i, boothId: wire.get(i.boothId).id })),
        },
    items,
  };
}
