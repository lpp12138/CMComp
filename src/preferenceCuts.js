import { fetchMapCuts } from "./circleSync.js";
import { resolveSpace } from "./layout.js";

const batchSize = 12;
const sides = ["thumbnailUrl", "secondThumbnailUrl"];

function usable(b, side) {
  const src = b[side];
  return (
    typeof src === "string" &&
    src.trim() &&
    src !== b.imageUrl &&
    src !== b.menuUrl
  );
}

function eligible(b, args) {
  return (
    b.marked &&
    !b.corporate &&
    !resolveSpace(b.space, b.day)?.corporate &&
    (!args.day || b.day === args.day) &&
    (!args.color || b.color === args.color)
  );
}

// Interleave date/color groups. IDs and stars determine the order, never
// whether a previous page just fetched a thumbnail.
function sample(booths, args) {
  const groups = new Map();
  for (const b of booths
    .filter((b) => eligible(b, args))
    .sort(
      (a, b) =>
        (a.color || 0) - (b.color || 0) ||
        a.day - b.day ||
        String(a.id).localeCompare(String(b.id)),
    )) {
    const key = b.day + "/" + (b.color || 0);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  }
  const ordered = [];
  for (let i = 0; groups.size; i++) {
    for (const [key, rows] of groups) {
      ordered.push(rows[i]);
      if (rows.length === i + 1) groups.delete(key);
    }
  }
  return ordered;
}

export function preferenceNames(booths, args = {}) {
  const names = new Map();
  for (const b of sample(booths, args)) {
    const name = b.name?.trim();
    if (!name) continue;
    const key = name.normalize("NFKC");
    if (!names.has(key)) names.set(key, name);
  }
  return [...names.values()];
}

function missingBlocks(batch) {
  const groups = new Map();
  for (const b of batch) {
    if (!b.sourceId && !b.webId) continue;
    const p = resolveSpace(b.space, b.day);
    if (
      !p?.block ||
      (usable(b, sides[0]) && (p.side !== "ab" || usable(b, sides[1])))
    )
      continue;
    const key = b.day + "/" + p.block;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length).slice(0, 3);
}

function sameCircle(b, row) {
  if (b.webId) return String(b.webId) === String(row.webId);
  const p = resolveSpace(row.space, row.day),
    old = resolveSpace(b.space, b.day);
  return (
    !!p &&
    !!old &&
    !!b.name &&
    p.code === old.code &&
    (!old.side || p.side === old.side) &&
    row.name?.normalize("NFKC").trim() === b.name.normalize("NFKC").trim()
  );
}

export async function preferenceCuts(ctx, args = {}, signal) {
  signal?.throwIfAborted();
  const ordered = sample(ctx.t.booths, args);
  const start =
    Number.isSafeInteger(args.offset) && args.offset > 0 ? args.offset : 0;
  const batch = ordered.slice(start, start + batchSize);
  let current = batch;
  if (
    ctx.isLocal &&
    ctx.capabilities?.catalog &&
    ctx.t.event === "C109" &&
    ctx.api
  ) {
    const groups = missingBlocks(batch);
    for (const targets of groups) {
      signal?.throwIfAborted();
      try {
        const result = await fetchMapCuts({
          day: targets[0].day,
          spaces: targets.map((b) => b.space),
          signal,
          // A desk can include another circle. Save only requested cuts,
          // never the website's star, memo, menu or promotional images.
          api: async (path, method, data) => {
            const rows = data.rows
              .filter(
                (r) =>
                  r.images?.length && targets.some((b) => sameCircle(b, r)),
              )
              .map(({ webId, day, space, name, images }) => ({
                webId,
                day,
                space,
                name,
                images,
              }));
            if (rows.length) return ctx.api(path, method, { rows });
          },
        });
        if (result.status !== "ready") break;
      } catch (error) {
        signal?.throwIfAborted();
        if (error.name === "AbortError") throw error;
        // Login, network and quota failures stop the batch, not the local preview.
        break;
      }
    }
    if (groups.length) {
      signal?.throwIfAborted();
      let team;
      try {
        team = await ctx.api("team");
      } catch (error) {
        if (error.name === "AbortError") throw error;
        team = ctx.t;
      }
      signal?.throwIfAborted();
      if (team.id !== ctx.t.id || team.event !== ctx.t.event)
        throw Error("清单已切换，请重新提问");
      const latest = new Map(team.booths.map((b) => [b.id, b]));
      current = batch
        .map((b) => latest.get(b.id))
        .filter((b) => b && eligible(b, args));
      try {
        await ctx.load?.();
      } catch (error) {
        if (error.name === "AbortError") throw error;
      }
      signal?.throwIfAborted();
    }
  }
  const images = [];
  let missing = batch.length;
  for (const b of current) {
    const { id, name, day, hall, space } = b;
    const seen = new Set();
    for (const side of sides) {
      if (!usable(b, side) || seen.has(b[side])) continue;
      seen.add(b[side]);
      images.push({ id, name, day, hall, space, src: b[side], side });
    }
    if (seen.size) missing--;
  }
  const end = start + batch.length;
  return {
    total: ordered.length,
    nextOffset: end < ordered.length ? end : null,
    missing,
    images,
  };
}
