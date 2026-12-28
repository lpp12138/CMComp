import {
  legacyProgress,
  legacyPurchased,
  migrateProgress,
  progressLabels,
} from "./progress.js";
import { withCompanyArt } from "./companyArt.js";
import { publicLink, shareFields } from "./circle.js";
import { tr } from "./i18n.js";

export const rowKey = (b) =>
  b.sourceId ||
  (/^corp-[123]-ms-\d+$/.test(b.id)
    ? b.id
    : JSON.stringify([b.name, b.day, b.hall, b.space]));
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

export class TeamItemConflict extends Error {}

function teamItemsByBooth(personal, chosen, previous) {
  const result = new Map();
  if (!previous) return result;
  const remote = new Map(previous.booths.map((b) => [b.id, b]));
  const local = new Map(personal.booths.map((b) => [b.id, b]));
  const targets = new Map();
  for (const item of previous.items) {
    if (!item.id?.startsWith("team-")) continue;
    const old = remote.get(item.boothId);
    if (!old || !chosen.has(rowKey(old))) continue;
    if (!targets.has(old.id)) {
      const key = rowKey(old);
      const exact = local.get(old.id);
      if (exact && rowKey(exact) === key) targets.set(old.id, exact);
      else {
        const matches = personal.booths.filter((b) => rowKey(b) === key);
        if (
          matches.length > 1 ||
          (matches.length && previous.booths.some((b) => b !== old && rowKey(b) === key))
        )
          throw new TeamItemConflict(
            tr("队伍商品匹配到多个摊位，请核对重复摊位后再发布。") +
              ` D${old.day} · ${old.hall} ${old.space} ${old.name}`,
          );
        targets.set(old.id, matches[0]);
      }
    }
    const target = targets.get(old.id);
    if (!target) continue; // Remote-only rows are copied in full below.
    if (!result.has(target.id)) result.set(target.id, []);
    result.get(target.id).push({ ...item, boothId: target.id });
  }
  return result;
}

export function makeTable(personal, chosen, previous, withNotes) {
  const booths = [],
    items = [];
  const localKeys = new Set(personal.booths.map(rowKey));
  const teamItems = teamItemsByBooth(personal, chosen, previous);
  for (const b of personal.booths) {
    if (!chosen.has(rowKey(b))) continue;
    const { id, color, sourceId } = b;
    const products = personal.items.filter((v) => v.boothId === id);
    const state = b.progress ? b : legacyProgress(products);
    booths.push({
      ...sharedFields(b),
      progress: state.progress,
      ...(state.progress === "queued" && !state.progressAt && state.progressBy
        ? { progressBy: state.progressBy }
        : {}),
      progressNote: state.progressNote || "",
      progressAt: b.progressAt || "",
      id,
      color,
      sourceId,
      note: withNotes ? b.note : "",
    });
    items.push(...products.map(itemFields));
    for (const i of teamItems.get(id) || [])
      if (!products.some((row) => row.id === i.id)) items.push(i);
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
    ...(previous?.priorities?.length
      ? { priorities: previous.priorities }
      : {}),
  };
}

export function combined(repo, login, records, teamId, event = "C109") {
  const booths = [],
    items = [],
    shares = [];
  const members = Array.from(
    new Set([login, ...records.map((r) => r.login)]),
  ).map((id) => ({ id, name: id }));
  // Several contributors can use different names for the same physical desk.
  // Keep their aliases until every share has been read, then discard priority
  // edits for circles no longer present at that desk.
  const priorityNames = new Map();
  const priorityName = (name) =>
    typeof name === "string" ? name.normalize("NFKC").trim() : "";
  const priorities = new Map();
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
      booths: table.booths.map((b) => ({
        ...(event === "C109" ? withCompanyArt(b) : b),
      })),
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
      shares.push({
        memberId: owner,
        source: b.id,
        boothId: id,
        color: b.color ?? null,
      });
      if (!groups.has(id)) {
        const entry = { ...b, id, color: 0, owners: [] };
        groups.set(id, entry);
        booths.push(entry);
      }
      const entry = groups.get(id);
      if (!priorityNames.has(id)) priorityNames.set(id, new Set());
      priorityNames.get(id).add(priorityName(b.name));
      // The lowest nonzero Circle color wins, independent of member order.
      if (Number.isInteger(b.color) && b.color > 0 && b.color <= 18)
        entry.color = Math.min(entry.color || 19, b.color);
      if (b.corporate) {
        entry.corporate = true;
        if (b.boothId && !entry.boothId) entry.boothId = b.boothId;
      }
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
  for (const { login: owner, table } of records) {
    for (const row of table.priorities || []) {
      const key = boothKey(row);
      const name = priorityName(row.name);
      if (!name || !priorityNames.get(key)?.has(name)) continue;
      const old = priorities.get(key);
      const time = Date.parse(row.priorityAt);
      const value = row.priorityOverride;
      if (
        !Number.isFinite(time) ||
        !(
          value === null ||
          (Number.isInteger(value) && value >= 0 && value <= 18)
        )
      )
        continue;
      if (!old || time > old.time || (time === old.time && owner > old.owner))
        priorities.set(key, { time, owner, value });
    }
  }
  for (const b of booths) {
    const choice = priorities.get(b.id);
    b.priorityOverride = choice?.value ?? null;
    b.priority = b.priorityOverride ?? b.color;
    if (choice) b.priorityAt = new Date(choice.time).toISOString();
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
