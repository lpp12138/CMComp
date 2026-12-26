import { resolveSpace } from "./layout.js";
import { socialLinks } from "./social.js";
import { profile } from "./browserScan.js";

const cached = new Map();
export const foldName = (s) =>
  (s || "").normalize("NFKC").toLowerCase().replace(/\s+/gu, "");

// Cards also display guest credits. Only structured profile fields are
// evidence of ownership. Circle.ms may explicitly supply an empty list.
export function menuProfileLinks(booth) {
  if (Array.isArray(booth.profileUrls))
    return socialLinks({ socialUrls: booth.profileUrls });
  return socialLinks({ ...booth, description: undefined });
}

export function xHandle(booth) {
  for (const { href } of menuProfileLinks(booth)) {
    const ref = profile(href);
    if (ref?.[0] === "x") return ref[1];
  }
}

function account(row) {
  const handles = new Set();
  // Descriptions can mention guests. Only use direct official profile links.
  for (const { href } of menuProfileLinks({
    profileUrls: row.profileUrls,
    socialUrl: row.socialUrl,
    socialUrls: row.socialUrls,
  })) {
    const ref = profile(href);
    if (ref?.[0] === "x" && /^\/\w+\/?$/.test(new URL(href).pathname))
      handles.add(ref[1]);
  }
  return handles.size === 1 ? [...handles][0] : null;
}

function resolvedProfile(booth, handle) {
  const socialUrl = "https://x.com/" + handle;
  return {
    ...booth,
    socialUrl,
    ...(Array.isArray(booth.profileUrls)
      ? { profileUrls: [socialUrl, ...booth.profileUrls] }
      : {}),
  };
}

async function lookup(booth, desk, request, signal) {
  const { day, webId } = booth;
  const input = {
    action: "mapCuts",
    day,
    block: desk.code.slice(0, -2),
    spaces: [desk.code],
  };
  async function load(id) {
    const result = await request(
      "webcatalog",
      { ...input, ...(id ? { profileId: String(id) } : { lookup: true }) },
      signal,
    );
    signal?.throwIfAborted();
    if (result.status === "empty") return;
    if (result.status !== "ready") return null;
    const matches = (result.rows || []).filter((row) => {
      if (row.day !== day || (id && String(row.webId) !== String(id)))
        return false;
      const point = resolveSpace(row.space, day);
      if (point?.code !== desk.code || (desk.side && point.side !== desk.side))
        return false;
      return id || (booth.name && foldName(row.name) === foldName(booth.name));
    });
    if (matches.length === 1) return matches[0];
  }
  const row = await load(webId);
  if (row === null) return null;
  if (!row) return "";
  const handle = account(row);
  if (handle || webId || !/^\d+$/.test(row.webId)) return handle || "";
  const detail = await load(row.webId);
  if (detail === null) return null;
  return (detail && account(detail)) || "";
}

// An explicit scan can consult Circle.ms without editing the user's library.
// Resolve at most one batch, serially. A login or rate-limit stops lookups.
export async function menuProfiles(
  booths,
  request,
  signal,
  progress,
  needsSearch,
  limit,
) {
  const now = Date.now();
  for (const [key, item] of cached) if (item.until <= now) cached.delete(key);
  const work = [];
  const rows = booths.map((b, index) => {
    if (
      b.corporate ||
      !(b.webId || String(b.sourceId).startsWith("C109:")) ||
      xHandle(b)
    )
      return b;
    const desk = resolveSpace(b.space, b.day);
    if (!desk || desk.corporate) return b;
    const key = JSON.stringify([b.webId, b.sourceId, b.name, b.day, b.space]);
    const hit = cached.get(key);
    if (hit) return hit.handle ? resolvedProfile(b, hit.handle) : b;
    if (work.length < limit && needsSearch("name", b.name?.trim()))
      work.push({ index, key, desk });
    return b;
  });
  if (
    !work.length ||
    rows.some((b) => xHandle(b) && needsSearch("x", xHandle(b)))
  )
    return rows;
  progress("正在核对 Circle.ms…");
  for (const { index, key, desk } of work) {
    signal?.throwIfAborted();
    try {
      const handle = await lookup(rows[index], desk, request, signal);
      if (handle === null) break;
      cached.set(key, {
        handle,
        until: Date.now() + (handle ? 360 : 15) * 60000,
      });
      if (handle) rows[index] = resolvedProfile(rows[index], handle);
    } catch {
      signal?.throwIfAborted();
      break;
    }
  }
  return rows;
}
