import { cutClock } from "./cutClock.js";
import { withDeferredCuts, mediaUrl } from "./boothFields.js";
import { validateAmounts } from "./cloudValidation.js";
import { readMenuImage, storedMenuImages, verifiedImage } from "./menuCache.js";
import { packKeys, savePack, tripImages, tripImageCache } from "./offline.js";
import { boothGenre } from "./venueGenres.js";
import { activeEvent, dayNumbers, carryFavorites } from "./events.js";
import { migrateProgress, progressLabels } from "./progress.js";
import { companyById, missingCompanyPlacement } from "./companies.js";
import { mergePurchases } from "./personalSync.js";
import { resolveSpace } from "./layout.js";
import { socialLinks } from "./social.js";
import { lookupCircle } from "./circle.js";
const database = "cmcomp-personal";
const format = "cmcomp-personal-v1";
// A cut stays a Blob until a consumer actually reads its URL.
const media = new Map();

// Browsers expose randomUUID only on HTTPS and loopback origins. The same
// workspace should work during LAN use as well.
function createId() {
  return (
    crypto.randomUUID?.() ??
    crypto.getRandomValues(new Uint32Array(4)).join("-")
  );
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(database, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("workspace");
      req.result.createObjectStore("images");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function requireValue(value, message) {
  if (!value) throw Error(message);
  return value;
}

function imageBlob(value) {
  requireValue(
    value instanceof Blob &&
      value.size &&
      /^image\/(png|jpeg|gif|webp)$/.test(value.type),
    "请上传 PNG、JPEG、WebP 或 GIF 图片",
  );
  requireValue(value.size <= 16 * 1024 * 1024, "图片不能超过 16 MiB");
  return value;
}

function attachment(id, blob) {
  if (!media.has(id) && blob) media.set(id, { blob });
  return media.get(id);
}

function forget(id) {
  const entry = media.get(id);
  if (!entry) return;
  if (entry.url) URL.revokeObjectURL(entry.url);
  // An obsolete row must not re-create a URL or read a restored same-ID cut.
  entry.blob = undefined;
  media.delete(id);
}

const mediaKeys = (state) => [
  ...Object.values(state.maps),
  ...state.booths.map((b) => b.photoId).filter(Boolean),
  ...state.booths.flatMap((b) => b.cutIds || []),
];

// Cold opens can need thousands of cuts. Read contiguous runs in key order
// within this transaction so gaps and other events never shift image IDs.
function readMedia(images, ids, blobs) {
  function single(id) {
    const request = images.get(id);
    request.onsuccess = () => {
      if (request.result) blobs.set(id, request.result);
    };
  }
  if (ids.size < 128) return ids.forEach(single);
  // Bound the key scan for an event that owns only a small fraction of storage.
  const limit = ids.size * 2;
  const scan = images.getAllKeys(null, limit);
  scan.onsuccess = () => {
    const keys = scan.result;
    for (let start = 0; start < keys.length; ) {
      if (!ids.has(keys[start])) {
        start++;
        continue;
      }
      let end = start;
      while (end - start < 512 && end < keys.length && ids.delete(keys[end]))
        end++;
      if (end === start + 1) single(keys[start]);
      else {
        const range = IDBKeyRange.bound(keys[start], keys[end - 1]);
        const request = images.getAll(range);
        const offset = start;
        request.onsuccess = () => {
          request.result.forEach((blob, i) => blobs.set(keys[offset + i], blob));
        };
      }
      start = end;
    }
    if (keys.length === limit) ids.forEach(single);
  };
}

function render(state, blobs) {
  const me = { id: "self", name: "我" };

  const url = (id) => mediaUrl(attachment(id, blobs.get(id)));
  return {
    ...state,
    me,
    members: [me],
    name: "我的收藏",
    id: state.event === "C109" ? "personal" : "personal:" + state.event,
    personal: true,
    event: state.event,
    maps: Object.fromEntries(
      Object.entries(state.maps).map(([day, id]) => [day, url(id)]),
    ),
    booths: state.booths.map(({ photoId, cutIds, detailCutAt, ...b }) => {
      if (state.event === "C109" && !b.corporate && !b.genre) {
        const genre = boothGenre(b);
        if (genre) b.genre = genre;
      }
      if (photoId) {
        b.imageUrl = url(photoId);
        // Object URLs change on reload even for an unchanged upload.
        b.menuPhotoId = photoId;
      }
      if (cutIds?.length) {
        return withDeferredCuts(b, cutIds.map((id) => attachment(id, blobs.get(id))));
      }
      return b;
    }),
  };
}

function validBooth(data, imported = false) {
  const b = {
    hall: "",
    space: "",
    day: 1,
    note: "",
    x: null,
    y: null,
    socialUrl: "",
    circleUrl: "",
    imageUrl: "",
    menuUrl: "",
    marked: false,
    ...data,
  };
  requireValue(b.name?.trim(), "请填写社团名");
  requireValue([1, 2, 3].includes(b.day), "请选择参展日期");
  b.name = b.name.trim();
  for (const key of [
    "socialUrl",
    "circleUrl",
    "imageUrl",
    "menuUrl",
    "thumbnailUrl",
    "secondThumbnailUrl",
  ]) {
    if (key.toLowerCase().includes("thumbnail") && !b[key]) {
      delete b[key];
      continue;
    }
    b[key] = b[key]?.trim() || "";
    if (b[key] && (!/^https?:\/\//i.test(b[key]) || !URL.canParse(b[key]))) {
      if (!imported) throw Error("请填写完整的 http 或 https 链接");
      b[key] = "";
    }
  }
  return b;
}

function identity(b) {
  return JSON.stringify([
    b.day,
    b.name.trim().normalize("NFKC"),
    b.space.normalize("NFKC").replace(/[\sー−-]/gu, ""),
  ]);
}

// Printed table codes are unique across C109 halls. WebCatalog and the
// printed map sometimes assign adjacent halls to the same table.
const deskLabel = (space) =>
  space?.normalize("NFKC").replace(/[\s「」『』‐ー–—−·-]/gu, "");

function cutKey({ name, day, space }) {
  const label = deskLabel(space);
  const desk = label?.match(
    /([ァ-ヺぁ-ゖA-Za-z])(\d{1,2})(?:[aA][bB]|[aAbB])?$/u,
  );
  if (!desk || !name) return null;
  return JSON.stringify([
    Number(day),
    desk[1],
    Number(desk[2]),
    name.normalize("NFKC").replace(/\s+/gu, ""),
  ]);
}

// A cut key groups namesakes at one desk. Binding a catalog identity also
// requires the correct side. Keep every candidate so insertion order cannot
// hide the exact match behind its neighbour.
function placementIndex() {
  const groups = new Map();
  const key = (b) => cutKey(b) || identity(b);
  const side = (b) =>
    deskLabel(b.space)?.match(/(ab|[ab])$/i)?.[1].toLowerCase() || "";
  return {
    add(b) {
      const k = key(b);
      if (!groups.has(k)) groups.set(k, new Set());
      groups.get(k).add(b);
    },
    remove(b) {
      groups.get(key(b))?.delete(b);
    },
    match(b) {
      const group = groups.get(key(b));
      if (!group) return;
      const wanted = side(b);
      const exact = [];
      const fallback = [];
      for (const row of group) {
        const other = side(row);
        if (other === wanted) exact.push(row);
        else if (!other || !wanted) {
          // The official CSV omits a/ab but explicitly identifies b.
          if ((other === "b" && b.rawRow) || (wanted === "b" && row.rawRow))
            continue;
          fallback.push(row);
        }
      }
      const matches = exact.length ? exact : fallback;
      if (matches.length === 1) return matches[0];
    },
  };
}

function decodeBase64(base64) {
  // Avoid an intermediate array and one callback per byte on a page of cuts.
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(base64);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function decodeImage(type, base64) {
  return imageBlob(new Blob([decodeBase64(base64)], { type }));
}

function decodeCuts(data, byWebId = false) {
  requireValue(
    data?.format === "cmcomp-cuts-C109" && Array.isArray(data.rows),
    "请选择 C109 摊位缩略图文件",
  );
  const cuts = new Map();
  const missingCuts = new Set();
  for (const row of data.rows) {
    const key = byWebId && row.webId ? "web:" + row.webId : cutKey(row);
    if (!key || !Array.isArray(row.images) || !row.images.length) continue;
    try {
      const blobs = row.images.slice(0, 2).map((image) => {
        const parts = /^data:(image\/\w+);base64,(.+)$/.exec(image);
        requireValue(parts, "无法读取摊位缩略图");
        return decodeImage(parts[1], parts[2]);
      });
      cuts.set(key, blobs);
    } catch (error) {
      // A broken live card can be retried without losing its neighbours.
      // Explicit cut-file imports remain atomic.
      if (!byWebId) throw error;
      const cell = resolveSpace(row.space, row.day);
      if (cell) missingCuts.add(cell.code);
    }
  }
  return { cuts, total: data.rows.length, missingCuts: [...missingCuts] };
}

const lineBreaks = (value = "") => value.replace(/\r\n?/g, "\n");

// Track the last imported values only while edits are pending. Each field
// follows the official file unless it has a distinct local edit.
function updateCircle(booth, patch, importing = false) {
  const note = lineBreaks(booth.circleNote);
  const previous = booth.circleBase ?? { circleNote: note, color: booth.color };
  const current = {
    circleNote: lineBreaks(patch.circleNote ?? note),
    color: Number(patch.color ?? booth.color),
  };
  const base = importing ? current : previous;
  if (!importing)
    requireValue(
      Number.isInteger(current.color) &&
        current.color >= 1 &&
        current.color <= 18,
      "收藏颜色应为 1 至 18",
    );
  if (!importing || note === previous.circleNote) {
    if (lineBreaks(booth.note) === note) booth.note = current.circleNote;
    booth.circleNote = current.circleNote;
  }
  if (!importing || booth.color === previous.color) booth.color = current.color;
  booth.circleDirty =
    booth.circleNote !== base.circleNote || booth.color !== base.color;
  if (booth.circleDirty) booth.circleBase = base;
  else delete booth.circleBase;
}

// Keep the user's intent and the visible state in the same transaction. A
// change back to the original value still needs to supersede a write in flight.
function queueFavorite(b, data) {
  requireValue(b.sourceId || b.webId, "请选择从 Circle.ms 导入的收藏");
  const marked = data.marked ?? true;
  const patch = { marked };
  const previous = b.favoritePending?.draft ?? b.favoritePending?.patch;
  const pending = { revision: createId(), patch };
  if (marked) {
    const color = data.color ?? previous?.color;
    const note = data.circleNote ?? previous?.circleNote;
    if (color != null) patch.color = Number(color);
    if (note != null) patch.circleNote = lineBreaks(note);
    updateCircle(b, {
      color: patch.color ?? (b.color || 1),
      circleNote: patch.circleNote,
    });
  } else {
    // Keep unsent fields local until this removal is confirmed. Only patch
    // goes to Circle.ms, and confirmation discards the entire pending entry.
    const draft = {};
    if (previous?.color != null) draft.color = previous.color;
    if (previous?.circleNote != null) draft.circleNote = previous.circleNote;
    if (!previous && b.circleDirty && b.circleBase) {
      if (b.color !== b.circleBase.color) draft.color = b.color;
      if (b.circleNote !== b.circleBase.circleNote)
        draft.circleNote = b.circleNote;
    }
    if (Object.keys(draft).length) pending.draft = draft;
    if (lineBreaks(b.note) === lineBreaks(b.circleNote)) b.note = "";
    b.color = 0;
    b.circleNote = "";
  }
  b.marked = marked;
  b.circleDirty = true;
  b.favoritePending = pending;
  delete b.waitForFavorite;
  return b;
}

function favorites(state, rows, complete, discard) {
  const byWebId = new Map();
  const sources = new Map();
  const positions = new Map();
  const catalog = placementIndex();
  function index(b) {
    if (b.webId && !byWebId.get(b.webId)) byWebId.set(b.webId, b);
    if (b.sourceId) sources.set(String(b.sourceId), b);
    positions.set(identity(b), b);
    if (b.catalog) catalog.add(b);
  }
  for (const b of state.booths) index(b);
  let added = 0,
    updated = 0;
  for (const row of rows) {
    const next = validBooth({ marked: true, ...row }, true);
    const old =
      (next.webId && byWebId.get(next.webId)) ||
      (next.sourceId && sources.get(String(next.sourceId))) ||
      positions.get(identity(next)) ||
      catalog.match(next);
    if (!old) {
      const b = {
        ...next,
        id: createId(),
        circleNote: next.circleNote ?? next.note,
        circleDirty: false,
      };
      index(b);
      state.booths.push(b);
      added++;
    } else {
      if (old.catalog) catalog.remove(old);
      if (!old.official && !old.catalog && !old.sourceId)
        old.personalEntry = true;
      if (old.catalog && !old.sourceId) {
        if (!old.favoritePending) old.marked = true;
        delete old.catalog;
      }
      if (row.official) {
        old.official = true;
        if (!old.circleDirty) old.marked = next.marked;
      }
      if (next.socialUrls?.length) {
        old.socialUrls = socialLinks({
          ...next,
          socialUrls: [...next.socialUrls, ...(old.socialUrls || [])],
        }).map((link) => link.href);
      }
      if (next.webId && old.circleUrl === lookupCircle(old.name))
        old.circleUrl = next.circleUrl;
      if (next.webId && next.webId !== old.webId) {
        const previous = old.webId;
        old.webId = next.webId;
        // Only an actual WCID conflict invalidates a cached favorite.
        if (previous) {
          old.cutIds?.forEach(discard);
          for (const key of ["cutIds", "thumbnailUrl", "secondThumbnailUrl", "catalogRevision", "detailCutAt"])
            delete old[key];
          old.circleUrl = "https://webcatalog.circle.ms/circle/" + next.webId;
        }
        if (previous && byWebId.get(previous) === old)
          byWebId.set(previous, state.booths.find((b) => b.webId === previous));
      }
      if (next.color && !old.favoritePending)
        updateCircle(
          old,
          { circleNote: next.circleNote ?? next.note, color: next.color },
          true,
        );
      if (next.rawRow) old.rawRow = next.rawRow;
      positions.delete(identity(old));
      if (old.sourceId && next.sourceId && old.sourceId !== next.sourceId)
        sources.delete(String(old.sourceId));
      Object.assign(old, {
        sourceId: next.sourceId || old.sourceId,
        author: next.author || old.author,
        description: next.description || old.description,
        name: old.renamed ? old.name : next.name,
        ...(!old.relocated && {
          hall: next.hall,
          space:
            old.webId &&
            cutKey(old) === cutKey(next) &&
            !/[ab]$/i.test(next.space)
              ? old.space
              : next.space,
          day: next.day,
        }),
      });
      for (const key of [
        "socialUrl",
        "circleUrl",
        "imageUrl",
        "menuUrl",
        "thumbnailUrl",
        "secondThumbnailUrl",
      ]) {
        if (!old[key] && next[key]) old[key] = next[key];
      }
      index(old);
      updated++;
    }
  }
  // Only a complete WebCatalog export can report a removed favorite.
  // Never delete a booth, a local-only star, a note or an order.
  if (complete) {
    const present = new Set(rows.map((b) => b.sourceId));
    for (const b of state.booths) {
      if (
        b.official &&
        b.sourceId &&
        b.marked &&
        !b.circleDirty &&
        !present.has(b.sourceId)
      ) {
        b.marked = false;
        b.color = 0;
        delete b.waitForFavorite;
        updated++;
      }
    }
  }
  state.importedAt = new Date().toISOString();
  return { added, updated };
}

function mutate(state, path, method, data, images, deleted, updates) {
  const [route, id, action] = path.split("?")[0].split("/");
  function byId(key) {
    const saved = state.booths.find((v) => v.id === key);
    if (saved) return saved;
    const entry = validBooth(
      requireValue(state.event === "C109" && companyById(key), "摊位不存在"),
    );
    state.booths.push(entry);
    return entry;
  }
  function discard(key) {
    if (!key) return;
    images.delete(key);
    deleted.push(key);
  }
  if (
    route === "company-placements" &&
    method === "PATCH" &&
    state.event === "C109"
  ) {
    const placements = new Map(data.map((row) => [String(row.boothId), row]));
    let updated = 0;
    for (const saved of state.booths) {
      if (!saved.corporate || !saved.boothId) continue;
      const row = placements.get(String(saved.boothId));
      const placement = missingCompanyPlacement(saved, row);
      if (!placement) continue;
      Object.assign(saved, placement);
      updated++;
    }
    return { updated };
  }
  if (route === "booth-social" && method === "PATCH") {
    // A directory response can race a local edit, move or deletion. Only
    // update fields that still match the snapshot taken on open.
    const b = state.booths.find((v) => v.id === data.id);
    if (
      !b ||
      b.webId !== data.webId ||
      b.day !== data.day ||
      b.space !== data.space
    )
      return { changed: false };
    // A profile's own description or menu update can change derived links.
    // Check the stored snapshot before applying any fields from this reply.
    const before = socialLinks(b).map(({ href }) => href);
    let changed = false;
    for (const [key, { previous, value }] of Object.entries(data.fields || {})) {
      const current = key === "genre" ? boothGenre(b) : b[key];
      if ((current || "") !== previous || current === value) continue;
      if (key === "name" && b.renamed) continue;
      if (key === "imageUrl" && b.photoId) continue;
      if (key.endsWith("Url") && b.personalEntry && b[key]) continue;
      b[key] = value;
      changed = true;
    }
    if (
      data.links.length &&
      JSON.stringify(before) === JSON.stringify(data.previousLinks || [])
    ) {
      const current = changed ? socialLinks(b).map(({ href }) => href) : before;
      const merged = socialLinks({
        ...b,
        socialUrls: [...current, ...data.links],
      }).map(({ href }) => href);
      if (merged.length > current.length) {
        b.socialUrls = merged;
        b.socialUrl ||= merged[0];
        changed = true;
      }
    }
    if (data.returnLinks && JSON.stringify(before) === JSON.stringify(data.previousLinks || []))
      return { changed, committedLinks: socialLinks(b).map(({href})=>href) };
    return { changed };
  }
  if (route === "webcatalog" && method === "POST") {
    // A concurrent sidebar lookup may already have bound this exact row.
    // Validate inside the write transaction before merging anything.
    if (data.bindId) {
      const [row] = data.rows;
      const index = placementIndex();
      for (const b of state.booths) index.add(b);
      const current = row && index.match(row);
      if (data.rows.length !== 1 || !current || current.id !== data.bindId ||
          current.corporate || (current.webId && current.webId !== row.webId) ||
          state.booths.some(b => b.id !== current.id && b.webId === row.webId))
        throw Error("未能核对官网链接，请重试");
    }
    const result = mutate(
      state,
      "catalog",
      "POST",
      { rows: data.rows },
      images,
      deleted,
      updates,
    );
    const cuts = mutate(state, "cuts", "POST", data, images, deleted, updates);
    if (data.precacheCuts) {
      // Count durable references after the merge. An empty or partial
      // refresh can keep a previous image, including both sides of AB.
      const expected = new Map(
        data.rows.map((b) => [b.webId, b.space.endsWith("ab") ? 2 : 1]),
      );
      for (const b of state.booths) {
        const count = expected.get(b.webId);
        if (count && b.cutIds?.length >= count) expected.delete(b.webId);
      }
      result.incompleteCuts = expected.size;
    }
    return {
      ...result,
      matched: cuts.matched,
      skipped: data.skipped,
      ...(data.missingCuts.length && { missingCuts: data.missingCuts }),
    };
  }
  if (route === "catalog" && method === "POST") {
    const webIndex = new Map();
    for (const b of state.booths) if (b.webId) webIndex.set(b.webId, b);
    // Most cut repairs target known WCIDs. Only normalize the whole
    // directory's names and placements if a positional match is needed.
    let index;
    function matchPlacement(b) {
      if (!index) {
        index = placementIndex();
        for (const booth of state.booths) index.add(booth);
      }
      return index.match(b);
    }
    let added = 0,
      enriched = 0;
    for (const row of data.rows) {
      requireValue(
        dayNumbers(state.event).includes(row.day ?? 1),
        "请选择参展日期",
      );
      const { favoriteColor, ...fields } = row;
      const b = validBooth(
        {
          ...fields,
          marked: !!favoriteColor,
          catalog: true,
          ...(data.manualCatalog ? { manualCatalog: true } : {}),
          ...(favoriteColor ? { color: favoriteColor } : {}),
        },
        true,
      );
      const candidate = webIndex.get(b.webId) || matchPlacement(b);
      const old =
        b.webId && candidate?.webId && b.webId !== candidate.webId
          ? null
          : candidate;
      if (!old) {
        b.id = createId();
        state.booths.push(b);
        index?.add(b);
        if (b.webId) webIndex.set(b.webId, b);
        added++;
        continue;
      }
      const revision = old.catalogRevision;
      const waiting = old.waitForFavorite;
      if (b.catalogRevision) old.catalogRevision = b.catalogRevision;
      let changed = false;
      if (data.manualCatalog && !old.manualCatalog) {
        old.manualCatalog = true;
        changed = true;
      }
      if (
        favoriteColor != null &&
        !old.circleDirty &&
        !old.waitForFavorite &&
        (old.marked !== !!favoriteColor || (old.color || 0) !== favoriteColor)
      ) {
        old.marked = !!favoriteColor;
        old.color = favoriteColor;
        changed = true;
      }
      if (
        old.waitForFavorite &&
        favoriteColor === (old.marked ? old.color : 0) &&
        (fields.circleNote == null ||
          lineBreaks(fields.circleNote) === lineBreaks(old.circleNote))
      )
        delete old.waitForFavorite;
      // A visible card may expose only a subset of the full profile.
      if (b.socialUrls?.length) {
        const links = socialLinks({
          ...old,
          socialUrls: [...(old.socialUrls || []), ...b.socialUrls],
        }).map((link) => link.href);
        if (JSON.stringify(links) !== JSON.stringify(old.socialUrls)) {
          old.socialUrls = links;
          changed = true;
        }
      }
      if (
        fields.circleNote != null &&
        !old.waitForFavorite &&
        !old.circleDirty &&
        fields.circleNote !== old.circleNote
      ) {
        old.circleNote = fields.circleNote;
        changed = true;
      }
      if (b.pr?.length && JSON.stringify(old.pr) !== JSON.stringify(b.pr)) {
        old.pr = b.pr;
        changed = true;
      }
      if (
        b.webId &&
        !old.relocated &&
        !old.space.match(/[ab]$/i) &&
        b.space.match(/[ab]$/i)
      ) {
        old.space = b.space;
        changed = true;
      }
      for (const field of [
        "socialUrl",
        "circleUrl",
        "menuUrl",
        "imageUrl",
        "author",
        "genre",
        "description",
        "webId",
        "thumbnailUrl",
        "secondThumbnailUrl",
      ]) {
        if (!old[field] && b[field]) {
          old[field] = b[field];
          changed = true;
        }
      }
      if (changed) enriched++;
      if (
        changed ||
        revision !== old.catalogRevision ||
        waiting !== old.waitForFavorite
      )
        updates?.booths.add(old);
    }
    return { added, enriched };
  }
  if (route === "favorites" && method === "POST")
    return favorites(state, data.rows, data.complete, discard);
  if (route === "favoritePending" && method === "PATCH")
    return queueFavorite(byId(id), data);
  if (route === "confirmed" && method === "PATCH") {
    const b = byId(id);
    if (data.revision !== b.favoritePending?.revision) return b;
    delete b.favoritePending;
    if (
      !b.note ||
      b.note.replace(/\r\n?/g, "\n") ===
        (b.circleNote ?? "").replace(/\r\n?/g, "\n")
    )
      b.note = data.circleNote ?? "";
    b.webId = data.webId;
    b.marked = data.marked;
    b.color = data.marked ? data.color : 0;
    b.circleNote = data.circleNote ?? "";
    b.circleDirty = false;
    delete b.circleBase;
    b.waitForFavorite = true;
    return b;
  }
  if (route === "circle" && method === "PATCH") {
    const b = byId(id);
    requireValue(b.sourceId || b.webId, "请选择从 Circle.ms 导入的收藏");
    if (b.favoritePending) return queueFavorite(b, data);
    updateCircle(b, data);
    return b;
  }
  if (route === "cuts" && method === "POST") {
    let matched = 0;
    // A typical WebCatalog page has only WCIDs. Avoid normalizing thousands
    // of unrelated names and desk codes unless this batch has positional cuts.
    const positional = [...data.cuts.keys()].some(
      (key) => !key.startsWith("web:"),
    );
    for (const b of state.booths) {
      if (!data.cuts.size) break;
      let key = b.webId && "web:" + b.webId;
      if (!key || !data.cuts.has(key)) {
        if (!positional) continue;
        key = cutKey(b);
      }
      const blobs = data.cuts.get(key);
      if (!blobs || (data.rows && b.cutIds?.length > blobs.length)) continue;
      // This runs inside the same read/write transaction as the blob swap.
      // A list already in flight when detail committed is stale only for
      // that WCID. Later list reads still replace full images normally.
      if (b.cutIds?.length && data.cutReadAt < b.detailCutAt) continue;
      const preview = data.previews?.has(key);
      if (preview && b.cutIds?.length >= blobs.length) continue;
      data.cuts.delete(key);
      // An AB preview can fill a missing half without downsampling the
      // full-resolution first half. A later directory read replaces both.
      const keep = preview ? b.cutIds || [] : [];
      if (!preview) b.cutIds?.forEach(discard);
      if (data.detailCut) b.detailCutAt = cutClock();
      b.cutIds = blobs.map((blob, i) => {
        if (keep[i]) return keep[i];
        const imageId = createId();
        images.put(blob, imageId);
        updates?.blobs.set(imageId, blob);
        return imageId;
      });
      updates?.booths.add(b);
      matched++;
    }
    return { matched, skipped: data.total - matched };
  }
  if (route === "map" || (route === "booths" && action === "image")) {
    const b = route === "map" ? null : byId(id);
    const day = new URLSearchParams(path.split("?")[1]).get("day");
    if (!b)
      requireValue(dayNumbers(state.event).includes(+day), "请选择参展日期");
    discard(b ? b.photoId : state.maps[day]);
    if (b) {
      delete b.photoId;
      b.imageUrl = "";
    } else delete state.maps[day];
    if (method === "DELETE") return { imageUrl: "" };
    const imageId = createId();
    images.put(imageBlob(data), imageId);
    if (b) {
      b.photoId = imageId;
      b.personalEntry = true;
    } else state.maps[day] = imageId;
    return { imageId };
  }
  if (path === "booths/batch" && method === "POST") {
    const booths = data.rows.map((row) =>
      mutate(state, "booths", method, row, images, deleted),
    );
    return { booths };
  }
  if (route === "booths") {
    const old = id ? byId(id) : {};
    if (method === "DELETE") {
      discard(old.photoId);
      old.cutIds?.forEach(discard);
      state.booths = state.booths.filter((b) => b.id !== id);
      state.items = state.items.filter((i) => i.boothId !== id);
      return { ok: true };
    }
    if (old.photoId && data.imageUrl !== undefined) {
      if (data.imageUrl === media.get(old.photoId)?.url)
        data = { ...data, imageUrl: old.imageUrl };
      else {
        discard(old.photoId);
        delete old.photoId;
      }
    }
    const next = validBooth({ ...old, ...data, id: id || createId() });
    if (
      !id ||
      ["imageUrl", "menuUrl"].some((k) => data[k] && data[k] !== old[k])
    )
      next.personalEntry = true;
    if ("progress" in data || "progressNote" in data) {
      requireValue(
        Object.hasOwn(progressLabels, next.progress),
        "摊位进度错误",
      );
      next.progressNote =
        next.progress === "other" ? String(next.progressNote || "").trim() : "";
      if (
        next.progress !== (old.progress || "pending") ||
        next.progressNote !== (old.progressNote || "")
      ) {
        next.progressBy = "我";
        next.progressAt = new Date(
          Math.max(Date.now(), (Date.parse(old.progressAt) || 0) + 1),
        ).toISOString();
      }
    }
    if (old.sourceId) {
      if (next.name !== old.name) next.renamed = true;
      if (
        next.hall !== old.hall ||
        next.space !== old.space ||
        next.day !== old.day
      )
        next.relocated = true;
    }
    requireValue(
      dayNumbers(state.event).includes(next.day),
      "请选择本届参展日期",
    );
    if (!id) state.booths.push(next);
    else Object.assign(old, next);
    return next;
  }
  if (path === "items/batch" && method === "POST") {
    requireValue(
      Array.isArray(data.rows) && data.rows.length,
      "请添加至少一件物品",
    );
    return data.rows.map(
      ({ name, quantity, price, limit, bundle, purchased }) =>
        mutate(
          state,
          "items",
          "POST",
          {
            name,
            ...(limit ? { limit } : {}),
            ...(bundle ? { bundle } : {}),
            ...(purchased != null ? { purchased } : {}),
            quantity: quantity ?? 1,
            price: price ?? 0,
            boothId: data.boothId,
          },
          images,
          deleted,
        ),
    );
  }
  if (route === "items") {
    const old = id
      ? requireValue(
          state.items.find((i) => i.id === id),
          "购买项不存在",
        )
      : {};
    if (method === "DELETE") {
      state.items = state.items.filter((i) => i.id !== id);
      return { ok: true };
    }
    const i = {
      price: 0,
      quantity: 1,

      ...old,
      ...data,
      id: id || createId(),
      requesterId: "self",
    };
    byId(i.boothId);
    validateItem(i);
    delete i.status;
    delete i.buyerId;
    if (!id) state.items.push(i);
    else Object.assign(old, i);
    return i;
  }
  throw Error("个人清单不支持此操作");
}

async function encodeImage(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let start = 0; start < bytes.length; start += 16384)
    binary += String.fromCharCode(...bytes.subarray(start, start + 16384));
  return { type: blob.type, base64: btoa(binary) };
}

function backupLinks(workspace) {
  // Maps in the personal database are upload IDs, not network addresses.
  return tripImages({ booths: workspace.booths });
}

async function backup(workspace, blobs) {
  for (const id of mediaKeys(workspace))
    imageBlob(requireValue(blobs.get(id), "备份缺少图片"));
  const images = Object.create(null);
  for (const [id, blob] of blobs) images[id] = await encodeImage(blob);
  const downloads = [];
  const links = backupLinks(workspace);
  if (links.length && workspace.event === activeEvent()) {
    const available = new Set([
      ...(await storedMenuImages()),
      ...(await packKeys()),
    ]);
    if (await globalThis.caches?.has?.(tripImageCache).catch(() => false)) {
      const cache = await caches.open(tripImageCache);
      for (const key of await cache.keys()) available.add(key.url);
    }
    for (const url of links) {
      if (!available.has(url)) continue;
      const blob = await readMenuImage(url);
      if (blob) downloads.push({ url, ...(await encodeImage(blob)) });
    }
  }
  // Request timing only orders in-flight reads in this database.
  for (const booth of workspace.booths) delete booth.detailCutAt;
  return { format, workspace, images: { ...images }, downloads };
}

async function decodeDownloads(state, downloads) {
  if (downloads === undefined) return; // Older v1 files contain uploads only.
  requireValue(Array.isArray(downloads), "请选择 CMComp 个人清单备份");
  if (!downloads.length) return;
  const links = new Set(backupLinks(state));
  const entries = new Map();
  for (const { url, type, base64 } of downloads) {
    requireValue(
      links.delete(url) &&
        typeof base64 === "string" &&
        base64.length <= 32 * 1024 * 1024,
      "请选择 CMComp 个人清单备份",
    );
    const bytes = decodeBase64(base64);
    const blob = await verifiedImage(new Blob([bytes], { type }));
    entries.set(url, requireValue(blob, "备份缺少图片"));
  }
  return entries;
}

function migratePersonalState(state) {
  // Convert legacy purchase status before dropping team ownership.
  migrateProgress(state);
  for (const item of state.items) item.requesterId = "self";
  return state;
}

function validateItem(i) {
  requireValue(i.name?.trim(), "请填写物品名");
  requireValue(
    Number.isSafeInteger(i.price) &&
      i.price >= 0 &&
      Number.isSafeInteger(i.quantity) &&
      i.quantity > 0,
    "请检查价格和数量",
  );
  requireValue(
    i.limit == null || (Number.isInteger(i.limit) && i.limit >= 0),
    "请检查限购数量",
  );
  requireValue(
    i.purchased == null ||
      (Number.isInteger(i.purchased) &&
        i.purchased >= 0 &&
        i.purchased <= i.quantity),
    "已购数量应在需求数量以内",
  );
}

function decodeBackup(data) {
  requireValue(data?.format === format, "请选择 CMComp 个人清单备份");
  const state = structuredClone(data.workspace);
  state.booths = state.booths.map((b) => validBooth(b));
  const dates = dayNumbers(state.event || "C109");
  function uniqueIds(rows) {
    const ids = new Set();
    for (const { id } of rows) {
      requireValue(typeof id === "string" && id.trim() && !ids.has(id), "备份中的编号无效或重复");
      ids.add(id);
    }
    return ids;
  }
  const ids = uniqueIds(state.booths);
  uniqueIds(state.items);
  requireValue(
    state.booths.every((b) => dates.includes(b.day)),
    "请选择参展日期",
  );
  for (const i of state.items) validateItem(i);
  requireValue(
    state.items.every((i) => ids.has(i.boothId)),
    "备份中有缺少摊位的物品",
  );
  const blobs = new Map();
  for (const id of new Set(mediaKeys(state))) {
    const { type, base64 } = requireValue(data.images[id], "备份缺少图片");
    blobs.set(id, decodeImage(type, base64));
  }
  return { state, blobs };
}

function restoreImages(restore, previous, others, images, deleted) {
  // Legacy restores may already have shared an image key across events.
  const owned = new Set(mediaKeys(previous));
  for (const other of others) {
    if ((other.event || "C109") === previous.event) continue;
    for (const id of mediaKeys(other)) owned.delete(id);
  }
  for (const id of owned) {
    deleted.push(id);
    images.delete(id);
  }
  const ids = new Map();
  for (const [id, blob] of restore.blobs) {
    // Keep only keys exclusively owned by this event. A UUID collision
    // must abort the transaction before it can replace an unrelated blob.
    const next = owned.has(id) ? id : createId();
    ids.set(id, next);
    images.add(blob, next);
  }
  const { maps, booths } = restore.state;
  for (const day of Object.keys(maps)) maps[day] = ids.get(maps[day]);
  for (const booth of booths) {
    delete booth.detailCutAt;
    if (booth.photoId) booth.photoId = ids.get(booth.photoId);
    if (booth.cutIds) booth.cutIds = booth.cutIds.map((id) => ids.get(id));
  }
}

// Keep writes short, but match inherited favorites only after all batches
// have been merged. A later row can make an earlier name ambiguous.
export async function importCatalog(rows, event = activeEvent()) {
  const size = 250;
  let added = 0,
    enriched = 0;
  for (let i = 0; i < rows.length; i += size) {
    const result = await personalApi(
      "catalog",
      "POST",
      {
        manualCatalog: true,
        moreBatches: i + size < rows.length,
        rows: rows.slice(i, i + size),
      },
      event,
    );
    added += result.added;
    enriched += result.enriched;
  }
  return { added, enriched };
}

// A request observes and writes the latest workspace in one short IDB transaction.
// Decoding and encoding backup images happens outside the transaction.
export async function personalApi(
  path,
  method = "GET",
  data,
  event = activeEvent(),
) {
  if (event !== "C109" && ["webcatalog", "cuts", "favorites"].includes(path))
    throw Error("本届官方目录尚未开放");
  if (path === "inherit" && method === "POST") {
    const previous = await personalApi(
      "following",
      "GET",
      undefined,
      data.from,
    );
    data = previous.booths
      .filter((b) => b.marked && !b.corporate)
      .map(({ name, author, note, color }) => ({ name, author, note, color }));
  }

  if (path === "cuts" && method === "POST") {
    if (data.upgrade) {
      const { rows } = data;
      data = {
        ...decodeCuts(data, true), rows,
        cutReadAt: data.cutReadAt,
        detailCut: data.detailCut === true,
      };
    } else data = decodeCuts(data);
  }
  let updates;
  const directory = path === "webcatalog" && data?.directory === true;
  const incremental = data?.visibleCuts === true;
  if (path === "webcatalog" && method === "POST") {
    if (directory || incremental)
      updates = { booths: new Set(), blobs: new Map() };
    const previews = new Set();
    const rows = [];
    const accepted = [];
    for (const {
      name,
      day,
      space,
      webId,
      revision,
      mapPreview,
      genre,
      images,
      thumbnailUrl,
      secondThumbnailUrl,
      pr,
      favoriteColor,
      socialUrls,
      socialUrl,
      menuUrl,
      imageUrl,
      description,
      author,
      circleNote,
      circleUrl,
    } of data.rows) {
      const p = resolveSpace(space, day);
      // A live directory entry can precede a local map correction.
      // Its WCID still identifies the card and images without coordinates.
      if (
        !name?.trim() ||
        (!p && !(data.directory && webId && dayNumbers(event).includes(+day)))
      )
        continue;
      const row = {
        name,
        day: +day,
        ...(genre ? { genre: boothGenre({ genre }) } : {}),
        webId,
        ...(revision ? { catalogRevision: revision } : {}),
        thumbnailUrl,
        secondThumbnailUrl,
        ...(favoriteColor != null ? { favoriteColor } : {}),
        ...(pr?.length ? { pr } : {}),
        space: p ? p.code + p.side : space || "",
        hall: p?.hall || "",
        circleUrl: circleUrl || lookupCircle(name),
        socialUrls,
        socialUrl,
        menuUrl,
        imageUrl,
        description,
        author,
        circleNote,
      };
      rows.push(row);
      if (mapPreview && webId) previews.add("web:" + webId);
      accepted.push({ ...row, images });
    }
    requireValue(rows.length, "未找到与 C109 会场匹配的摊位");
    data = {
      ...decodeCuts({ format: "cmcomp-cuts-C109", rows: accepted }, true),
      rows,
      bindId: data.bindId,
      cutReadAt: data.cutReadAt,
      detailCut: data.detailCut === true,
      previews,
      skipped: data.rows.length - rows.length,
      precacheCuts: data.precacheCuts === true,
    };
  }
  const restore =
    path === "restore" && method === "POST" ? decodeBackup(data) : null;
  if (restore && (restore.state.event || "C109") !== event)
    throw Error("请切换到备份所属的活动后再恢复");
  if (restore && data.downloads?.length && event !== activeEvent())
    throw Error("请切换到备份所属的活动后再恢复");
  const downloads =
    restore && (await decodeDownloads(restore.state, data.downloads));
  const db = await openDB();
  const read = method === "GET";
  const blobs = new Map(),
    deleted = [];
  let state, result;
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(
        ["workspace", "images"],
        read ? "readonly" : "readwrite",
      );
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || Error("未能保存本地数据"));
      const records = tx.objectStore("workspace"),
        images = tx.objectStore("images");
      // Event keys are strings. Array keys hold device sync baselines.
      const workspaces =
        restore && records.getAll(IDBKeyRange.upperBound([], true));
      const syncing = path === "sync-purchases" && method === "POST";
      const syncKey = syncing && ["purchases", event, data.scope];
      const previous = syncing && records.get(syncKey);
      const get = records.get(event);
      get.onsuccess = () => {
        try {
          state = get.result || {
            booths: [],
            items: [],
            maps: {},
            importedAt: null,
          };
          state.event = event;
          migratePersonalState(state);
          if (syncing) {
            if (!data.active()) throw Error("个人清单同步失败");
            if (data.ack) {
              if (
                previous.result?.revision === data.ack.revision - 1 &&
                (previous.result.version ?? null) === (data.parentVersion ?? null)
              )
                records.put(data.ack, syncKey);
              result = { ok: true };
              return;
            }
            result = mergePurchases(
              state,
              previous.result,
              data.remote,
              identity,
              validBooth,
              validateItem,
              data.choice,
            );
            if (result.changed) {
              validateAmounts(state.items);
              records.put(state, event);
            }
            records.put(result.baseline, syncKey);
            return;
          }
          if (read && path === "following") return;
          if (read) {
            const ids = new Set();
            for (const id of mediaKeys(state))
              if (path === "backup" || !media.has(id)) ids.add(id);
            readMedia(images, ids, blobs);
            return;
          }
          if (restore) {
            restoreImages(restore, state, workspaces.result, images, deleted);
            // A local backup omitting a purchase is not a request to delete it
            // remotely. Start a fresh merge for every identity in this event.
            const prefix = ["purchases", event];
            records.delete(
              IDBKeyRange.bound(prefix, [...prefix, []], false, true),
            );
            state = migratePersonalState(restore.state);
            result = { ok: true };
          } else if (path === "inherit") {
            state.following = data;
            result = { count: data.length };
          } else
            result = mutate(state, path, method, data, images, deleted, updates);
          if (restore || (method !== "DELETE" && path.split("/")[0] === "items"))
            validateAmounts(state.items);
          state.event = event;
          if (
            state.following?.length &&
            !(path === "catalog" && data.moreBatches) &&
            [
              "inherit",
              "catalog",
              "favorites",
              "webcatalog",
              "booths",
              "import",
            ].includes(path.split("/")[0])
          ) {
            const before = state.following.length;
            carryFavorites(state);
            if (state.following.length !== before) updates = undefined;
          }
          // Repeated watches can return the same metadata with no new cuts.
          // Preserve the normal reload fallback for a stale caller.
          if (updates && !result.added && !updates.booths.size) return;
          if (path !== "booth-social" || result.changed) records.put(state, event);
        } catch (e) {
          tx.abort();
          reject(e);
        }
      };
    });
  } finally {
    db.close();
  }
  for (const id of deleted) forget(id);
  // A new directory page still requires a fresh workspace read. Reuse the
  // committed image bytes instead of immediately reading them back from IDB.
  if (directory && updates)
    for (const [id, blob] of updates.blobs) attachment(id, blob);
  // Publish only committed URLs. A new booth or an uncached attachment
  // requires a normal team reload; never emit incomplete replacements.
  if (incremental && updates && !result.added && updates.booths.size) {
    const subset = { event, maps: {}, booths: [...updates.booths] };
    if (mediaKeys(subset).every((id) => updates.blobs.has(id) || media.has(id)))
      result.cutUpdates = render(subset, updates.blobs).booths;
  }
  // The pack has its own database and may share URLs with other workspaces.
  // Publish only after the personal transaction has committed.
  if (downloads) {
    try {
      await savePack(
        event === "C109" ? "personal" : "personal:" + event,
        downloads,
      );
    } catch {
      result.downloadsFailed = true;
    }
  }
  if (read && path === "following") return state;
  if (read)
    return path === "backup" ? backup(state, blobs) : render(state, blobs);
  if (/^(items|booths|restore)(\/|$)/.test(path))
    globalThis.window?.dispatchEvent?.(new CustomEvent("cmcomp-purchases", { detail: event }));
  if (result.imageId) return { imageUrl: mediaUrl(attachment(result.imageId, data)) };
  return result;
}
