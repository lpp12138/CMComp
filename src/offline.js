import { eventKey } from "./events.js";
import { basePath } from "./runtime.js";

export const tripImageCache = eventKey("cmcomp-images-v1:" + basePath);

// Read old downloads without creating empty caches on new installations.
export async function readTripImage(url) {
  return globalThis.caches?.match(url, {
    cacheName: tripImageCache,
    ignoreVary: true,
  });
}

// Keep credentials out of scoped pack keys as well as snapshots.
export function safePackUrl(url, scoped = true) {
  if (
    !url ||
    !/^https?:$/.test(url.protocol) ||
    url.username ||
    url.password ||
    /\/api(?:\/|$)/i.test(url.pathname)
  )
    return false;
  // Legacy personal backups use the original URL allowlist for validation.
  if (!scoped) return true;
  return ![...url.searchParams.keys()].some((key) =>
    /token|secret|password|signature|authorization|credential|^(?:auth|sig|key|api[_-]?key)$/i.test(
      key,
    ),
  );
}

// Only image fields belong in a pack. Never fetch post links or the object
// URLs of uploads already stored on this device.
export function tripImages(workspace, starred = false, selectedBooths) {
  // Workspace maps are shared by all saved ranges, but an empty selection
  // should not start an otherwise unrelated map download.
  if (
    selectedBooths &&
    !selectedBooths.some((booth) => !starred || booth.marked)
  )
    return [];
  const links = new Set();
  function add(value) {
    if (!value) return;
    const url = URL.parse(value, globalThis.location?.href);
    if (!safePackUrl(url, selectedBooths != null)) return;
    url.hash = "";
    links.add(url.href);
  }
  for (const map of Object.values(workspace.maps || {})) add(map);
  for (const b of selectedBooths ?? workspace.booths) {
    if (starred && !b.marked) continue;
    add(b.imageUrl);
    add(b.thumbnailUrl);
    add(b.secondThumbnailUrl);
  }
  return [...links];
}

const blockedUpgrades = new Set();
const upgradeListeners = new Set();
export const imageUpgradeBlocked = () => blockedUpgrades.size > 0;
export function subscribeImageUpgrade(listener) {
  upgradeListeners.add(listener);
  return () => upgradeListeners.delete(listener);
}
function setBlocked(req, blocked) {
  if (blocked) blockedUpgrades.add(req);
  else if (!blockedUpgrades.delete(req)) return;
  for (const listener of upgradeListeners) listener();
}

// Reuse one connection per image database. Release it when another tab
// requests an upgrade or deletion, and retry transient failures on next use.
export function imageDatabase(name, initialize, version = 1) {
  let connection;
  return () => {
    connection ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(name, version);
      // A blocked request resumes automatically when older connections close.
      req.onblocked = () => setBlocked(req, true);
      req.onupgradeneeded = () => {
        setBlocked(req, false);
        initialize(req.result, req.transaction);
      };
      req.onerror = () => {
        setBlocked(req, false);
        reject(req.error);
      };
      req.onsuccess = () => {
        setBlocked(req, false);
        const db = req.result;
        db.onversionchange = db.onclose = () => {
          connection = undefined;
          db.close();
        };
        resolve(db);
      };
    }).catch((error) => {
      connection = undefined;
      throw error;
    });
    return connection;
  };
}

// Explicit downloads must survive automatic cache eviction. Keep one copy per
// URL per event and separate references for each personal or team workspace.
const openPack = imageDatabase(eventKey("cmcomp-trips:" + basePath), (db) => {
  db.createObjectStore("images");
  db.createObjectStore("owners");
});

async function pack(mode, operation) {
  const db = await openPack();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["images", "owners"], mode);
    tx.onabort = () => reject(tx.error);
    const output = operation(
      tx.objectStore("images"),
      tx.objectStore("owners"),
    );
    tx.oncomplete = () => resolve(output?.result);
  });
}

export const packKeys = () => pack("readonly", (images) => images.getAllKeys());
export const packedImage = (url) =>
  pack("readonly", (images) => images.get(url));

// The directory asks for both sides of all nearby cards in one frame.
export async function packedImages(urls) {
  const reads = new Map();
  await pack("readonly", (images) => {
    for (const url of urls) reads.set(url, images.get(url));
  });
  return new Map(Array.from(reads, ([url, request]) => [url, request.result]));
}

export const clearPacks = () =>
  pack("readwrite", (images, owners) => {
    images.clear();
    owners.clear();
  });

export async function savePack(owner, entries) {
  if (!entries.size) return;
  await pack("readwrite", (images, owners) => {
    const existing = owners.get(owner);
    existing.onsuccess = () => {
      owners.put(
        [...new Set([...(existing.result || []), ...entries.keys()])],
        owner,
      );
      for (const [url, blob] of entries) images.put(blob, url);
    };
  });
}

export function setReferences(owner, links, prune) {
  return pack("readwrite", (images, owners) => {
    const existing = owners.get(owner);
    existing.onsuccess = () => {
      const previous = existing.result ?? [];
      const next = new Set(links);
      const dropped = new Set();
      for (const url of previous) {
        if (!prune) next.add(url);
        else if (!next.has(url)) dropped.add(url);
      }
      // Initial downloads, retries and unchanged snapshots need no global
      // scan. Ownership lists are sets, so their order is immaterial.
      if (next.size === previous.length && !dropped.size) return;
      if (next.size) owners.put([...next], owner);
      else owners.delete(owner);
      if (!dropped.size) return;
      // Only URLs this owner just relinquished can become unreferenced.
      // Check other owners one at a time, in this same write transaction.
      const others = owners.openCursor();
      others.onsuccess = () => {
        const cursor = others.result;
        if (cursor) {
          if (cursor.key !== owner)
            for (const url of cursor.value) dropped.delete(url);
          if (dropped.size) cursor.continue();
          return;
        }
        for (const url of dropped) images.delete(url);
      };
    };
  });
}

export function storePackedImage(url, blob, signal) {
  return pack("readwrite", (images) => {
    signal.throwIfAborted();
    images.put(blob, url);
  });
}
