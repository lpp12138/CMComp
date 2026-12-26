import { inLibrary } from "./library.js";
import { publicLink } from "./mcpLinks.js";
import { socialLinks } from "./social.js";

const hasImage = (b) => !!(b.imageUrl || b.photoId);
const hasMenu = (b) => !!b.menuUrl || hasImage(b);
const encoder = new TextEncoder();
const byteLength = (value) => encoder.encode(JSON.stringify(value)).length;
const labels = ["name", "author", "hall", "space"];

function shareableProfiles(booth) {
  const links = [];
  for (const { href } of socialLinks(booth)) {
    const link = publicLink(href);
    if (link) links.push(link);
    if (links.length === 6) break;
  }
  return links;
}

function savedRow(b) {
  const { id, name, author, day, hall, space, marked, color, priority } = b;
  return {
    id,
    name,
    author,
    day,
    hall,
    space,
    marked: !!marked,
    color,
    priority: priority || 0,
    hasMenu: hasMenu(b),
    hasImage: hasImage(b),
    circleUrl: publicLink(b.circleUrl),
    menuUrl: publicLink(b.menuUrl),
    imageUrl: b.photoId ? undefined : publicLink(b.imageUrl),
    socialUrls: shareableProfiles(b),
  };
}

export function listSavedMenus(args, { t, isLocal }, signal) {
  signal?.throwIfAborted();
  const {
    ids,
    day,
    color,
    marked,
    priority,
    missing,
    offset = 0,
    limit = 10,
  } = args;
  const saved = args.hasMenu ?? (ids || missing === true ? undefined : true);
  // Only passive catalog entries need an order lookup. Build it lazily and
  // never cache across calls: orders and stars can be edited in place.
  let ordered;
  function visible(b) {
    if (!isLocal || b.manualCatalog || inLibrary(b)) return true;
    if (!ordered) {
      ordered = new Set();
      for (const item of t.items) ordered.add(item.boothId);
    }
    return ordered.has(b.id);
  }
  const page = [];
  let total = 0;
  function consider(b) {
    if (
      (day && b.day !== day) ||
      (color && b.color !== color) ||
      (marked !== undefined && !!b.marked !== marked) ||
      (priority !== undefined && (b.priority || 0) !== priority) ||
      (missing !== undefined && hasImage(b) === missing) ||
      (saved !== undefined && hasMenu(b) !== saved) ||
      (!ids && !visible(b))
    )
      return;
    if (total >= offset && page.length < limit) page.push(b);
    total++;
  }
  const unknownIds = [];
  if (ids) {
    // Index only the requested IDs. A reverse scan preserves the last visible
    // entry per ID and can stop as soon as every requested entry is found.
    const requested = new Map(ids.map((id) => [id, null]));
    let remaining = requested.size;
    for (let i = t.booths.length - 1; remaining && i >= 0; i--) {
      const booth = t.booths[i];
      if (requested.get(booth.id) !== null || !visible(booth)) continue;
      requested.set(booth.id, booth);
      remaining--;
    }
    for (const [id, booth] of requested) {
      if (booth) consider(booth);
      else unknownIds.push(id);
    }
  } else {
    for (const booth of t.booths) consider(booth);
  }
  const results = [];
  // Account for UTF-8 bytes, not JS string length, under the 256 KiB bridge cap.
  let room = 240 * 1024 - byteLength(unknownIds);
  for (const booth of page) {
    const row = savedRow(booth);
    // Each code unit takes at least one byte. Avoid allocating a second
    // unbounded string and byte array for obviously oversized imports.
    let size = labels.some((key) => row[key]?.length > room)
      ? Infinity
      : byteLength(row) + 1;
    if (size > room) {
      if (results.length) break;
      // A single oversized imported name must not permanently stall a page.
      // Preserve the exact ID, links and flags, and signal any shortening.
      for (const key of labels) {
        if (typeof row[key] === "string" && row[key].length > 1024) {
          row[key] = row[key].slice(0, 1024).toWellFormed() + "…";
          row.truncated = true;
        }
      }
      size = byteLength(row) + 1;
      if (size > room) throw Error("单个摊位资料超过传输上限");
    }
    room -= size;
    results.push(row);
  }
  const end = offset + results.length;
  return {
    event: t.event,
    total,
    offset,
    nextOffset: end < total ? end : null,
    unknownIds,
    results,
  };
}
