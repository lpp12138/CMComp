import { activeEvent } from "./events.js";
import { scopeKey as encodeScope, rangeError } from "./offlineScope.js";
import {
  imageDatabase,
  packKeys,
  safePackUrl,
  setReferences,
  tripImages,
} from "./offline.js";
import { basePath } from "./runtime.js";

// Keep explicit snapshots independent of the live catalog and automatic cache.
const openScopes = imageDatabase("cmcomp-scopes:" + basePath, (db) => {
  const store = db.createObjectStore("scopes", { keyPath: "id" });
  store.createIndex("workspace", "workspace");
});

function workspaceKey(t) {
  if (!t?.id) throw Error("无法识别当前清单");
  return JSON.stringify([
    t.event || activeEvent(),
    !!t.personal,
    t.id,
    t.me?.id,
  ]);
}

async function transaction(mode, fn) {
  const db = await openScopes();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("scopes", mode);
    tx.onabort = () => reject(tx.error);
    const request = fn(tx.objectStore("scopes"));
    tx.oncomplete = () => resolve(request?.result);
  });
}

// Never serialize workspace credentials, pending edits, raw CSV rows or
// transient object URLs. Uploaded images live in the personal database.
const fields = [
  "id",
  "sourceId",
  "webId",
  "day",
  "hall",
  "space",
  "name",
  "author",
  "genre",
  "description",
  "marked",
  "color",
  "circleNote",
  "note",
  "corporate",
  "x",
  "y",
];
const links = [
  "circleUrl",
  "socialUrl",
  "menuUrl",
  "imageUrl",
  "thumbnailUrl",
  "secondThumbnailUrl",
];

function publicUrl(value) {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value)) return false;
  return safePackUrl(URL.parse(value));
}

function snapshot(booth) {
  const copy = {};
  for (const key of fields) {
    const value = booth[key];
    if (["string", "number", "boolean"].includes(typeof value))
      copy[key] = value;
  }
  for (const key of links) if (publicUrl(booth[key])) copy[key] = booth[key];
  for (const key of ["socialUrls", "pr"])
    if (Array.isArray(booth[key])) copy[key] = booth[key].filter(publicUrl);
  return copy;
}

export async function saveScope(
  t,
  selectedBooths,
  label,
  scopeKey = label,
  completion,
) {
  const workspace = workspaceKey(t);
  if (
    !selectedBooths?.length ||
    !label?.trim() ||
    typeof scopeKey !== "string" ||
    !scopeKey.trim()
  )
    throw Error("请选择社团范围");
  // Stable across language changes. The same id also owns the downloaded
  // images so updating one range cannot evict another range's shared images.
  const id = "scope:" + JSON.stringify([workspace, scopeKey]);
  const booths = selectedBooths.map(snapshot);
  const targets = tripImages(t, false, booths);
  const previous = await loadScope(t, id);
  if (previous) {
    const byId = new Map(previous.booths.map((b) => [b.id, b]));
    const saved = completion?.saved ?? new Set(await packKeys());
    const key = (value) => {
      const url = URL.parse(value);
      url.hash = "";
      return url.href;
    };
    for (const booth of booths) {
      const old = booth.id != null && byId.get(booth.id);
      if (!old) continue;
      for (const field of ["imageUrl", "thumbnailUrl", "secondThumbnailUrl"]) {
        const next = booth[field];
        const last = old[field];
        if (!next || !last || last === next || !publicUrl(last)) continue;
        if (
          saved.has(key(last)) &&
          (!saved.has(key(next)) || completion?.failures.has(key(next)))
        )
          booth[field] = last;
      }
    }
  }
  // Keep pending replacements and usable images until the snapshot is durable.
  const refs = [...new Set([...targets, ...tripImages(t, false, booths)])];
  await setReferences(id, refs, false);
  await transaction("readwrite", (store) =>
    store.put({
      workspace,
      id,
      label: label.trim(),
      booths,
      savedAt: Date.now(),
    }),
  );
  await setReferences(id, refs, true);
  return id;
}

// Older snapshots can have an arbitrary label instead of a canonical filter.
// Never guess a selection from a localized label.
function savedFilter(id) {
  if (typeof id !== "string" || !id.startsWith("scope:")) return;
  try {
    const [, key] = JSON.parse(id.slice(6));
    const [day, hall, block, from, to, query, starred, color] = JSON.parse(key);
    const scope = {
      day: String(day || ""),
      hall,
      block,
      from: String(from || ""),
      to: String(to || ""),
      query,
      starred,
      color: String(color || ""),
    };
    if (!rangeError(scope) && encodeScope(scope) === key) return scope;
  } catch {
    // The snapshot is still usable, just omit the filter shortcut.
  }
}

// Streaming the legacy store avoids retaining every saved range while
// settings are open. Only the expanded range needs a copy of its booths.
export async function loadScopeSummaries(t) {
  const workspace = workspaceKey(t);
  const summaries = [];
  await transaction("readonly", (store) => {
    const request = store.index("workspace").openCursor(workspace);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const { id, label, booths, savedAt } = cursor.value;
      summaries.push({
        id,
        label,
        count: booths.length,
        savedAt,
        filter: savedFilter(id),
      });
      cursor.continue();
    };
  });
  return summaries.sort((a, b) => b.savedAt - a.savedAt);
}

export async function loadScope(t, id) {
  const workspace = workspaceKey(t);
  const record = await transaction("readonly", (store) => store.get(id));
  if (record?.workspace !== workspace) return null;
  const { label, booths, savedAt } = record;
  return { id, label, booths, savedAt };
}

export async function loadScopes(t) {
  const workspace = workspaceKey(t);
  const records = await transaction("readonly", (store) =>
    store.index("workspace").getAll(workspace),
  );
  return records
    .sort((a, b) => b.savedAt - a.savedAt)
    .map(({ id, label, booths, savedAt }) => ({ id, label, booths, savedAt }));
}

export async function removeScope(t, id) {
  const workspace = workspaceKey(t);
  const found = await transaction("readwrite", (store) => {
    const request = store.get(id);
    request.onsuccess = () => {
      if (request.result?.workspace === workspace) store.delete(id);
    };
    return request;
  });
  if (found?.workspace === workspace) await setReferences(id, [], true);
}
