import { imageDatabase } from "./offline.js";
import { eventKey } from "./events.js";
import { basePath } from "./runtime.js";
import { decodeImage } from "./personal.js";

// Like the personal catalog, this belongs to the local browser profile and
// event. Keep it out of personal exports, team sync and the service worker.
const open = imageDatabase(eventKey("cmcomp-companies:" + basePath), (db) => {
  db.createObjectStore("booths", { keyPath: "boothId" });
});

async function transaction(mode, run) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("booths", mode);
    tx.onabort = () => reject(tx.error);
    try {
      const request = run(tx.objectStore("booths"));
      tx.oncomplete = () => resolve(request?.result);
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

export function clearCompanyCache() {
  return transaction("readwrite", (store) => store.clear());
}

export async function readCompanyCache() {
  return transaction("readonly", (store) => store.getAll());
}

export function writeCompanyCache(entries, removed) {
  return transaction("readwrite", (store) => {
    for (const entry of entries) store.put(entry);
    for (const id of removed) store.delete(id);
  });
}

// Only official public-facing fields and an embedded raster are cacheable.
// Never retain a page URL with query strings, credentials or personal edits.
export async function companyEntry(row, old) {
  const boothId = String(row.boothId || "");
  if (!/^\d+$/.test(boothId) || !row.name?.trim()) return;
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(
    row.thumbnailUrl,
  );
  let image = old?.image;
  if (match) {
    try {
      image = decodeImage(match[1], match[2]);
      // A refresh can return the same image even when the placement changed.
      // Keep its existing URL and avoid rewriting unchanged blobs.
      if (old?.image?.size === image.size && old.image.type === image.type) {
        const [before, after] = await Promise.all(
          [old.image, image].map(
            async (blob) => new Uint8Array(await blob.arrayBuffer()),
          ),
        );
        if (after.every((byte, i) => byte === before[i])) image = old.image;
      }
    } catch {
      // A broken replacement must not erase the last usable preview.
    }
  }
  const name = row.name.trim();
  const space = row.space || old?.space || "";
  const hall = row.hall || old?.hall || "";
  const samePlace = space === old?.space && hall === old?.hall;
  const rect = Array.isArray(row.rect) && row.rect.length === 4 && row.rect.every(Number.isFinite)
    ? row.rect : samePlace ? old?.rect : undefined;
  if (
    old &&
    name === old.name &&
    samePlace &&
    String(rect) === String(old.rect) &&
    image === old.image
  )
    return old;
  return { boothId, name, space, hall, rect, image, updated: Date.now() };
}

export function companyStats(entries) {
  let count = 0,
    bytes = 0,
    updated = 0;
  for (const entry of entries.values()) {
    updated = Math.max(updated, entry.updated);
    if (entry.image) {
      count++;
      bytes += entry.image.size;
    }
  }
  return { total: entries.size, count, bytes, updated };
}

// A single object URL is shared by all three days. Blobs stay in IndexedDB,
// while object URLs are released on replacement, logout or workspace change.
export function companyDirectory() {
  const entries = new Map();
  const urls = new Map();
  function drop(id) {
    if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
    urls.delete(id);
    entries.delete(id);
  }
  function put(entry) {
    const { boothId } = entry;
    if (urls.has(boothId) && entries.get(boothId)?.image !== entry.image) {
      URL.revokeObjectURL(urls.get(boothId));
      urls.delete(boothId);
    }
    entries.set(boothId, entry);
    if (entry.image && !urls.has(boothId))
      urls.set(boothId, URL.createObjectURL(entry.image));
  }
  return {
    entries,
    put,
    drop,
    reset() {
      for (const id of entries.keys()) drop(id);
    },
    rows() {
      return Array.from(entries.values(), ({ boothId, name, space, hall, rect }) => ({
        rect,
        boothId,
        name,
        space,
        hall,
        circleUrl: "https://webcatalog.circle.ms/booth/" + boothId,
        thumbnailUrl: urls.get(boothId),
      }));
    },
  };
}
