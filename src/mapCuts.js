import { hasThumbnail, mapBoothFields, officialId } from "./boothFields.js";
import { mapTarget } from "./mapOrders.js";
import { locate, resolveSpace, normalize } from "./layout.js";

// Decode the new pair before releasing either preview. Older profiles can
// contain 90×128 list icons in addition to the 56×80 map cuts.
export async function fullCut(src) {
  if (!src?.startsWith("data:image/")) return false;
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
    return img.naturalWidth > 90 && img.naturalHeight > 128;
  } catch {
    return false;
  }
}

// A connector returns image data, while a saved booth has object URLs.
export function hasCompleteCut(b) {
  const first = hasThumbnail(b) || b.images?.[0];
  const second = hasThumbnail(b, true) || b.images?.[1];
  return !!first && (!!second || resolveSpace(b.space, b.day)?.side !== "ab");
}

// The catalog export can omit "a" on a one-space entry. Never infer that a
// matching image also covers the second half of the desk.
export function needsCut(rows = [], filtered = false) {
  if (rows.some((b) => !hasCompleteCut(b))) return true;
  if (filtered) return false;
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
    const id = officialId(b);
    if (id) index.set("web:" + id, b);
    for (const id of new Set([key(b, true), key(b, false)]))
      index.set(id, index.has(id) ? null : b);
  }
  return index;
}
export function attachCuts(b, index) {
  const id = officialId(b);
  const local =
    (id && index.get("web:" + id)) ||
    index.get(key(b, true)) ||
    index.get(key(b, false));
  // A matching name and desk cannot override a conflicting official ID.
  if (!local || local.day !== b.day) return b;
  const localId = officialId(local);
  if (id && localId && id !== localId) return b;
  const point = locate(b), source = locate(local);
  if (point?.code !== source?.code) return b;
  const a = point?.side, c = source?.side;
  if (a && c && a !== c) return b;
  return {
    ...b,
    ...(!a && c ? { space: local.space } : {}),
    thumbnailUrl: local.thumbnailUrl,
    secondThumbnailUrl: local.secondThumbnailUrl || b.secondThumbnailUrl,
  };
}

// The team overlays occupied halves of the personal map. A missing suffix
// follows deskSlots: the unlabelled circle can have an explicit b neighbour.
export function mapNeighbors(personal, shared, day, orders, aliases) {
  const find = mapTarget(shared, day);
  const neighbors = [];
  for (const row of personal) {
    if (row.day !== day) continue;
    const point = locate(row);
    const target = find(row, point);
    if (target) {
      if (aliases) {
        if (!aliases.has(target.id)) aliases.set(target.id, []);
        aliases.get(target.id).push(row.id);
      }
      continue;
    }
    if (!point && !orders?.has(row.id)) continue;
    // These are display rows only. Never inherit team progress, or use a
    // personal primary key as the target of a team mutation.
    neighbors.push(mapBoothFields(row, (b) => ({
      ...b,
      id: "local-map:" + b.id,
      localBoothId: b.id,
      mapOnly: true,
      team: false,
      progress: "pending",
      progressAt: null,
      progressNote: "",
      owner: "",
    })));
  }
  return neighbors;
}
