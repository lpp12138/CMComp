import { hasThumbnail } from "./boothFields.js";
import { resolveSpace, normalize } from "./layout.js";

// A connector returns image data, while a saved booth has object URLs.
export function hasCompleteCut(b) {
  const first = b.thumbnailUrl || b.images?.[0];
  const second = b.secondThumbnailUrl || b.images?.[1];
  return !!first && (!!second || resolveSpace(b.space, b.day)?.side !== "ab");
}

// The catalog export can omit "a" on a one-space entry. Never infer that a
// matching image also covers the second half of the desk.
export function needsCut(rows = [], sharedOnly = false) {
  if (rows.some((b) => !hasCompleteCut(b))) return true;
  if (sharedOnly) return false;
  if (rows.some((b) => b.secondThumbnailUrl)) return false;
  const sides = new Set(rows.map((b) => resolveSpace(b.space, b.day)?.side));
  return !(sides.has("a") && sides.has("b"));
}

// The largest C109 map tile gives each side exactly 56×80 pixels.
// object-fit: contain scales only as far as the smaller dimension allows.
export function needsLargerCut(img, dpr = 1) {
  return (
    img.src.startsWith("blob:") &&
    ((img.naturalWidth === 56 && img.naturalHeight === 80) ||
      (img.naturalWidth === 90 && img.naturalHeight === 128)) &&
    Math.min(
      img.clientWidth / img.naturalWidth,
      img.clientHeight / img.naturalHeight,
    ) *
      dpr >
      1.1
  );
}

const canonicalName = (b) => b.name.normalize("NFKC").trim().replace(/\s/g, "");
function key(b, exact) {
  const p = resolveSpace(b.space, b.day);
  return JSON.stringify([
    b.day,
    p?.code || normalize(b.hall + b.space),
    exact ? p?.side : "",
    canonicalName(b),
  ]);
}

export function indexCuts(rows) {
  const index = new Map();
  for (const b of rows) {
    if (!hasThumbnail(b)) continue;
    if (b.webId) index.set("web:" + b.webId, b);
    for (const id of new Set([key(b, true), key(b, false)]))
      index.set(id, index.has(id) ? null : b);
  }
  return index;
}
export function attachCuts(b, index) {
  const local =
    (b.webId && index.get("web:" + b.webId)) ||
    index.get(key(b, true)) ||
    index.get(key(b, false));
  // A matching name and desk cannot override a conflicting official ID.
  if (!local || (b.webId && local.webId && String(b.webId) !== String(local.webId)))
    return b;
  const a = resolveSpace(b.space, b.day)?.side,
    c = resolveSpace(local.space, local.day)?.side;
  if (a && c && a !== c) return b;
  return {
    ...b,
    ...(!a && c ? { space: local.space } : {}),
    thumbnailUrl: local.thumbnailUrl,
    secondThumbnailUrl: local.secondThumbnailUrl || b.secondThumbnailUrl,
  };
}
