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
  const before = index(base?.items ?? []);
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
  // Revision counters can overtake an offline device after a restore. Check
  // the exact ancestor, not just the counter or the current server process.
  const history = Array.isArray(remote.history) ? remote.history : [];
  const version = history[0] ?? null;
  const distance = remote.revision - (base?.revision ?? 0);
  const continuous =
    !base ||
    base.revision === 0 ||
    (distance === 0
      ? (!base.version || base.version === version) &&
        equal(base.items, incoming)
      : distance > 0 && !!base.version && history[distance] === base.version);
  const merged = index(incoming);
  // An upload may commit even if the acknowledgement never arrives.
  // Rebase each confirmed row (including deletions) on what we actually sent.
  // Older baselines only recorded newly added rows in pending.
  const uncertain = new Set();
  if (!continuous) {
    // No proof of continuity (including old clients and expired history).
    // Never replay a pending write or infer a deletion on a different branch.
    for (const id of new Set([
      ...before.keys(),
      ...mine.keys(),
      ...merged.keys(),
    ]))
      if (!equal(mine.get(id), merged.get(id))) uncertain.add(id);
  } else if (base && remote.revision > base.revision) {
    for (const [id, sent] of base.attempt ??
      (base.pending || []).map((i) => [i.id, i])) {
      const received = merged.get(id);
      if (equal(received, sent)) {
        if (sent) before.set(id, sent);
        else before.delete(id);
      } else if (
        remote.revision > base.revision + 1 &&
        !equal(mine.get(id), received)
      ) {
        // Our write may have landed and then been superseded, even if the
        // latest server count happens to equal the pre-upload value.
        uncertain.add(id);
      }
    }
  }
  if (merged.size !== incoming.length) throw Error("个人清单同步失败");
  const conflicts = [];
  const selections = stateChoice?.side;
  const selectedSide = (i) =>
    Array.isArray(selections) ? selections[i] : selections;
  function resolve(id, item, other) {
    conflicts.push({
      id,
      local: item,
      server: other,
      ...(!continuous && { version, revision: remote.revision }),
    });
    return selectedSide(conflicts.length - 1) === "local" ? item : other;
  }
  // Only replay local edits since the last download. An unchanged offline
  // copy must never bring a remotely deleted item back.
  for (const id of new Set([...before.keys(), ...mine.keys(), ...uncertain])) {
    const item = mine.get(id),
      previous = before.get(id),
      other = merged.get(id);
    if (uncertain.has(id)) {
      const keep = resolve(id, item, other);
      if (keep) merged.set(id, keep);
      else merged.delete(id);
      continue;
    }
    if (equal(item, previous)) continue;
    if (!previous && other && !equal(item, other)) {
      // No common ancestor (for example, two copies of the same backup).
      // Neither device can tell which edit is newer.
      merged.set(id, resolve(id, item, other));
    } else if (previous && (!item || !other)) {
      // A deletion and a concurrent edit have no safe automatic ordering.
      const remaining = item || other;
      const keep =
        remaining && !equal(remaining, previous)
          ? resolve(id, item, other)
          : item;
      if (keep) merged.set(id, keep);
      else merged.delete(id);
    } else if (previous && other) {
      // Both options must retain independent edits. Only ask the user to
      // choose between fields changed differently on both devices.
      const next = { ...other };
      const disputed = new Set();
      for (const k of new Set([
        ...Object.keys(item),
        ...Object.keys(previous),
      ])) {
        if (item[k] === previous[k]) continue;
        next[k] = item[k];
        if (other[k] === previous[k] || other[k] === item[k]) continue;
        if (k === "purchased" && (other[k] ?? 0) === (item[k] ?? 0)) continue;
        disputed.add(k);
      }
      // If either possible merged count is invalid, the two quantities must
      // be reviewed together. Never clamp a purchase to a smaller request.
      const alternative = { ...next };
      for (const k of disputed) alternative[k] = other[k];
      if (
        next.purchased > next.quantity ||
        alternative.purchased > alternative.quantity
      ) {
        disputed.add("quantity");
        disputed.add("purchased");
        next.quantity = item.quantity;
        next.purchased = item.purchased;
        alternative.quantity = other.quantity;
        alternative.purchased = other.purchased;
      }
      merged.set(
        id,
        disputed.size
          ? resolve(id, product(next), product(alternative))
          : product(next),
      );
    } else merged.set(id, item);
  }
  // The confirmation is valid only for the exact rows shown before retrying.
  // Abort before changing the workspace, baseline or outgoing payload.
  if (
    conflicts.length &&
    (conflicts.some((_, i) => !["local", "server"].includes(selectedSide(i))) ||
      !equal(stateChoice.conflicts, conflicts))
  )
    throw Object.assign(Error("个人清单存在冲突"), {
      code: "PURCHASE_CONFLICT",
      conflicts,
    });
  const attempt = [];
  for (const { id } of incoming) {
    if (!merged.has(id)) attempt.push([id, undefined]);
  }
  const received = index(incoming);
  for (const [id, row] of merged)
    if (!equal(row, received.get(id))) attempt.push([id, row]);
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
    state.items = items.map((i) => {
      const old = original.get(i.id);
      if (equal(mine.get(i.id), i)) return old;
      const row = { ...i, requesterId: "self" };
      if (local.get(i.boothId)?.progress === "bought") {
        // The wire carries effective counts. A metadata-only update must
        // not turn an inherited purchase into a permanent item override.
        if (i.purchased == null) row.purchased = 0;
        else if (
          old?.boothId === i.boothId &&
          old.purchased == null &&
          old.quantity === i.quantity &&
          i.purchased === i.quantity
        )
          delete row.purchased;
      }
      return row;
    });
  }
  return {
    changed,
    baseline: {
      revision: remote.revision,
      version,
      items: incoming,
      attempt,
    },
    upload: equal(items, incoming)
      ? null
      : {
          revision: remote.revision,
          ...(Array.isArray(remote.history) && { version }),
          booths,
          items: items.map((i) => ({ ...i, boothId: wire.get(i.boothId).id })),
        },
    items,
  };
}
