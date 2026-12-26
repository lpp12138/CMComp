import { fetchMapCuts } from "./circleSync.js";
import { resolveSpace } from "./layout.js";
import { safePackUrl } from "./offline.js";

const batchSize = 12;
const sides = ["thumbnailUrl", "secondThumbnailUrl"];

// Keep grants tied to the reviewed card even when the workspace mutates
// in place while the cache or the model is responding.
export function visionIdentity(b) {
  return (
    b &&
    JSON.stringify([b.id, b.webId, b.sourceId, b.name, b.day, b.hall, b.space])
  );
}

// An imported link must never turn a vision request into a relative API
// request, a credentialed request or a request to the local machine.
export function usableVisionSource(src) {
  if (typeof src !== "string" || !src || src !== src.trim()) return false;
  if (src.startsWith("blob:")) return true;
  if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(src)) return true;
  if (!/^https?:\/\//i.test(src)) return false;
  const url = URL.parse(src);
  if (!safePackUrl(url)) return false;
  const host = url.hostname.replace(/\.$/, "");
  return (
    host.includes(".") &&
    !/(?:^|\.)(?:localhost|local|internal)$/i.test(host) &&
    !/^(?:0|10|127|169\.254|172\.(?:1[6-9]|2\d|3[01])|192\.168)\./.test(host)
  );
}

function key(src) {
  if (!src) return;
  if (/^(?:blob|data):/i.test(src)) return String(src).split("#", 1)[0];
  return (URL.parse(src)?.href || String(src)).split("#", 1)[0];
}

function usable(b, side) {
  const src = b[side];
  return (
    usableVisionSource(src) &&
    key(src) !== key(b.imageUrl) &&
    key(src) !== key(b.menuUrl)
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

export async function preferenceCuts(ctx, args = {}, signal, checkAccess) {
  signal?.throwIfAborted();
  const ordered = sample(ctx.t.booths, args);
  const start =
    Number.isSafeInteger(args.offset) && args.offset > 0 ? args.offset : 0;
  const batch = ordered.slice(start, start + batchSize);
  const reviewed = new Map(
    batch.map((b) => [
      b.id,
      {
        identity: visionIdentity(b),
        thumbnailUrl: b.thumbnailUrl,
        secondThumbnailUrl: b.secondThumbnailUrl,
      },
    ]),
  );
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
      checkAccess?.();
      try {
        const result = await fetchMapCuts({
          day: targets[0].day,
          spaces: targets.map((b) => b.space),
          signal,
          // A desk can include another circle. Save only requested cuts,
          // never the website's star, memo, menu or promotional images.
          api: async (path, method, data) => {
            checkAccess?.();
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
        checkAccess?.();
        if (error.name === "AbortError") throw error;
        // Login, network and quota failures stop the batch, not the local preview.
        break;
      }
    }
    if (groups.length) {
      signal?.throwIfAborted();
      checkAccess?.();
      let team;
      try {
        team = await ctx.api("team");
      } catch (error) {
        if (error.name === "AbortError") throw error;
        team = ctx.t;
      }
      signal?.throwIfAborted();
      checkAccess?.();
      if (
        team.id !== ctx.t.id ||
        team.event !== ctx.t.event ||
        team.me?.id !== ctx.t.me?.id
      )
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
    const original = reviewed.get(id);
    if (original.identity !== visionIdentity(b)) continue;
    const seen = new Set();
    for (const side of sides) {
      if (!usable(b, side) || seen.has(key(b[side]))) continue;
      seen.add(key(b[side]));
      images.push({
        id,
        name,
        day,
        hall,
        space,
        src: b[side],
        side,
        identity: original.identity,
        backfilled: !original[side],
      });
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
