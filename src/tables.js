import {
  legacyProgress,
  legacyPurchased,
  migrateProgress,
  progressLabels,
} from "./progress.js";
import { publicLink, shareFields } from "./circle.js";

export const rowKey = (b) =>
  b.sourceId || JSON.stringify([b.name, b.day, b.hall, b.space]);
// The same stall can be imported from Circle, the venue map, or a hand-written list.
// Never fold case: Japanese catalogs assign different blocks to A and a.
export function boothKey({ day = 1, hall = "", space = "", name }) {
  const clean = (s) =>
    String(s)
      .normalize("NFKC")
      .replace(/東/g, "东")
      .replace(/[\s「」『』‐ー–—−·・-]/gu, "");
  return JSON.stringify([
    Number(day),
    clean(hall),
    ...(clean(space) ? [clean(space)] : ["", clean(name)]),
  ]);
}

export function sharedFields(b) {
  return shareFields(b);
}

export function itemFields(i) {
  const { id, boothId, name, price, quantity } = i;
  const purchased = legacyPurchased(i);
  return {
    id,
    boothId,
    name,
    price,
    quantity,
    ...(i.limit ? { limit: i.limit } : {}),
    ...(i.bundle ? { bundle: i.bundle } : {}),
    ...(purchased != null ? { purchased } : {}),
  };
}

export function makeTable(personal, chosen, previous, withNotes) {
  const booths = [],
    items = [];
  const localKeys = new Set(personal.booths.map(rowKey));
  for (const b of personal.booths) {
    if (!chosen.has(rowKey(b))) continue;
    const { id, color, sourceId } = b;
    const products = personal.items.filter((v) => v.boothId === id);
    const state = b.progress ? b : legacyProgress(products);
    booths.push({
      ...sharedFields(b),
      progress: state.progress,
      progressNote: state.progressNote || "",
      progressAt: b.progressAt || "",
      id,
      color,
      sourceId,
      note: withNotes ? b.note : "",
    });
    items.push(...products.map(itemFields));
    for (const i of previous?.items || [])
      if (
        i.boothId === id &&
        i.id?.startsWith("team-") &&
        !products.some((row) => row.id === i.id)
      )
        items.push(i);
  }
  // Preserve rows maintained solely on other devices, including their progress edits.
  for (const b of previous?.booths || []) {
    if (!localKeys.has(rowKey(b)) && chosen.has(rowKey(b))) {
      booths.push(b);
      items.push(...previous.items.filter((i) => i.boothId === b.id));
    }
  }
  return {
    version: 1,
    booths,
    items,
    ...(previous?.updates?.length ? { updates: previous.updates } : {}),
  };
}

export function combined(repo, login, records, teamId, event = "C109") {
  const booths = [],
    items = [],
    shares = [];
  const members = Array.from(
    new Set([login, ...records.map((r) => r.login)]),
  ).map((id) => ({ id, name: id }));
  const groups = new Map(),
    latest = new Map();
  // Edits to a teammate's booth live in the editor's own table. At equal
  // timestamps, deterministic owner order makes all replicas converge.
  function consider(owner, b) {
    const id = boothKey(b),
      current = latest.get(id);
    if (!Object.hasOwn(progressLabels, b.progress)) return;
    const parsed = Date.parse(b.progressAt);
    const score = Number.isFinite(parsed) ? parsed : -Infinity;
    const tie = JSON.stringify([b.progress === "pending" ? 0 : 1, owner]);
    if (
      !current ||
      score > current.score ||
      (score === current.score && tie > current.tie)
    )
      latest.set(id, {
        score,
        tie,
        progress: b.progress,
        progressBy:
          b.progressAt || b.progress !== "pending" ? b.progressBy || owner : "",
        progressAt: b.progressAt || "",
        progressNote: b.progressNote || "",
      });
  }
  for (const { login: owner, table } of records) {
    if (
      table.version !== 1 ||
      !Array.isArray(table.booths) ||
      !Array.isArray(table.items)
    )
      throw Error(owner + " 的表格版本不兼容");
    const migrated = migrateProgress({
      booths: table.booths.map((b) => ({ ...b })),
      items: table.items.map((i) => ({ ...i })),
    });
    const ids = new Map();
    for (const b of migrated.booths) {
      for (const key of [
        "socialUrl",
        "menuUrl",
        "circleUrl",
        "imageUrl",
        "thumbnailUrl",
        "secondThumbnailUrl",
      ])
        if (b[key] && !publicLink(b[key])) delete b[key];
      b.socialUrls = Array.isArray(b.socialUrls)
        ? b.socialUrls.filter(publicLink)
        : [];
      const id = boothKey(b);
      ids.set(b.id, id);
      shares.push({ memberId: owner, source: b.id, boothId: id });
      if (!groups.has(id)) {
        const entry = { ...b, id, owners: [] };
        groups.set(id, entry);
        booths.push(entry);
      }
      const entry = groups.get(id);
      if (!entry.owners.includes(owner)) entry.owners.push(owner);
      for (const key of [
        "socialUrl",
        "menuUrl",
        "circleUrl",
        "imageUrl",
        "thumbnailUrl",
        "secondThumbnailUrl",
      ])
        if (!entry[key] && b[key]) entry[key] = b[key];
      entry.socialUrls = [
        ...new Set(
          [
            ...(entry.socialUrls || []),
            ...(b.socialUrls || []),
            b.socialUrl,
          ].filter(Boolean),
        ),
      ];
      consider(owner, b);
    }
    for (const b of table.updates || []) consider(owner, b);
    for (const i of migrated.items)
      if (ids.has(i.boothId))
        items.push({
          ...i,
          sourceItem: i.id,
          id: owner + ":" + i.id,
          boothId: ids.get(i.boothId),
          requesterId: owner,
        });
  }
  for (const b of booths) {
    const selected = latest.get(b.id);
    if (selected) {
      const { score, tie, ...progress } = selected;
      Object.assign(b, progress);
    }
  }
  return {
    id: teamId || "github:" + repo,
    me: members[0],
    name: repo,
    members,
    booths,
    items,
    shares,
    maps: {},
    event,
  };
}
