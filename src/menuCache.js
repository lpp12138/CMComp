import { useEffect, useState } from "react";
import { observeCatalogImage, showCatalogImage } from "./catalogImages.js";
import {
  imageDatabase,
  packedImage,
  packedImages,
  tripImageCache,
  readTripImage,
  setReferences,
  storePackedImage,
  tripImages,
  packKeys,
} from "./offline.js";
import { eventKey } from "./events.js";

// Keep downloaded menus separate from uploaded originals and team data.
// No service worker is required (including in the native web views).
const database = eventKey("cmcomp-menu-images");
const raster = /^image\/(png|jpeg|webp|gif|avif)$/i;
const policyKey = eventKey("cmcomp.menuCache");
export const menuCacheLimits = [64, 128, 256, 512, 1024];
export const menuCacheDays = [7, 30, 90, 180, 365];
const flight = new Map();
const waiting = [];
let downloading = 0;
let generation = new AbortController();

function normalizePolicy(value) {
  return {
    enabled: value?.enabled !== false,
    maxMB: menuCacheLimits.includes(value?.maxMB) ? value.maxMB : 256,
    days: menuCacheDays.includes(value?.days) ? value.days : 180,
  };
}

export function menuCachePolicy() {
  try {
    return normalizePolicy(
      JSON.parse(globalThis.localStorage?.[policyKey] || "null"),
    );
  } catch {
    return normalizePolicy();
  }
}

export async function saveMenuCachePolicy(value) {
  const policy = normalizePolicy({ ...menuCachePolicy(), ...value });
  localStorage[policyKey] = JSON.stringify(policy);
  if (!policy.enabled) await clearMenuCache();
  else await menuCacheStats();
}

function remote(value) {
  const url = URL.parse(value);
  if (!url || !/^https?:$/.test(url.protocol)) return;
  url.hash = "";
  return url.href;
}

const openCache = imageDatabase(
  database,
  (db, tx) => {
    if (!db.objectStoreNames.contains("images")) {
      db.createObjectStore("images");
      db.createObjectStore("sizes", { keyPath: "url" });
    }
    const sizes = tx.objectStore("sizes");
    sizes.createIndex("at", "at");
    const totals = db.createObjectStore("totals");
    // Count v1 downloads once during upgrade without reading any blobs.
    const rows = sizes.getAll();
    rows.onsuccess = () => {
      totals.put(
        {
          bytes: rows.result.reduce((sum, item) => sum + item.bytes, 0),
          count: rows.result.length,
        },
        "usage",
      );
    };
  },
  2,
);

async function transaction(mode, work) {
  const db = await openCache();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["images", "sizes", "totals"], mode);
    tx.onabort = () => reject(tx.error);
    const result = work(
      tx.objectStore("images"),
      tx.objectStore("sizes"),
      tx.objectStore("totals"),
    );
    tx.oncomplete = () => resolve(result?.());
  });
}

export async function readMenuImage(value, includeAutomatic = true) {
  const url = remote(value);
  if (!url) return;
  const pinned = await packedImage(url).catch(() => undefined);
  if (pinned) return pinned;
  return readUnpinnedImage(url, includeAutomatic);
}

// Group only synchronous lookups from the same directory frame. A later
// frame must see newly downloaded packs and legacy cache changes.
let catalogReads;
export function readCatalogCut(url) {
  if (!catalogReads) {
    const reads = new Map();
    const pinned = Promise.resolve().then(() => {
      catalogReads = undefined;
      return packedImages(reads.keys()).catch(() => undefined);
    });
    catalogReads = { reads, pinned };
  }
  const batch = catalogReads;
  if (!batch.reads.has(url)) {
    const read = batch.pinned.then(async (images) => {
      const blob = images?.get(url);
      if (blob) return blob;
      batch.legacy ??= hasLegacyCache();
      if (await batch.legacy) return readUnpinnedImage(url, false);
    });
    batch.reads.set(url, read);
  }
  return batch.reads.get(url);
}

async function hasLegacyCache() {
  try {
    return (await globalThis.caches?.has?.(tripImageCache)) ?? true;
  } catch {
    return true;
  }
}

async function readUnpinnedImage(url, includeAutomatic) {
  const cached = includeAutomatic && (await automaticImage(url));
  if (cached) return cached;
  // Old worker caches can contain opaque responses. Only use readable,
  // decodable image bytes, never an empty opaque blob or a login page.
  try {
    const old = await readTripImage(url);
    if (old?.ok) return await verifiedImage(await old.blob());
  } catch {}
}

async function automaticImage(url) {
  if (!globalThis.indexedDB || !menuCachePolicy().enabled) return;
  const signal = generation.signal;
  const blob = await transaction("readonly", (images, sizes) => {
    const metadata = sizes.get(url);
    let image;
    metadata.onsuccess = () => {
      if (metadata.result?.at > Date.now() - menuCachePolicy().days * 86400000)
        image = images.get(url);
      else if (metadata.result) void menuCacheStats().catch(() => {});
    };
    return () => image?.result;
  }).catch(() => undefined);
  if (!signal.aborted && raster.test(blob?.type)) return blob;
}

// Trim from metadata only, keeping each blob and its size in one transaction.
function trim(images, sizes, totals, write, list = false) {
  const previous = write && sizes.get(write.url);
  const request = totals.get("usage");
  let usage, keys;
  request.onsuccess = () => {
    usage = request.result ?? { count: 0, bytes: 0 };
    if (write) {
      if (!previous.result) usage.count++;
      usage.bytes += write.bytes - (previous.result?.bytes ?? 0);
      sizes.put(write);
    }
    const { enabled, maxMB, days } = menuCachePolicy();
    const cutoff = Date.now() - days * 86400000;
    const limit = enabled ? maxMB * 1024 * 1024 : 0;
    let changed = !!write;
    const oldest = sizes.index("at").openCursor();
    oldest.onsuccess = () => {
      const cursor = oldest.result;
      if (cursor && (cursor.key <= cutoff || usage.bytes > limit)) {
        images.delete(cursor.primaryKey);
        usage.count--;
        usage.bytes -= cursor.value.bytes;
        cursor.delete();
        changed = true;
        cursor.continue();
        return;
      }
      if (changed) totals.put(usage, "usage");
      if (list) keys = sizes.getAllKeys();
    };
  };
  return () => (list ? keys.result : usage);
}

export async function menuCacheStats() {
  return globalThis.indexedDB
    ? transaction("readwrite", trim)
    : { count: 0, bytes: 0 };
}

// Reclaim expired entries even when no new images are downloaded.
void menuCacheStats().catch(() => {});

async function store(url, blob, signal) {
  await transaction("readwrite", (images, sizes, totals) => {
    signal.throwIfAborted();
    images.put(blob, url);
    return trim(images, sizes, totals, {
      url,
      bytes: blob.size,
      at: Date.now(),
    });
  });
}

async function load(url, signal, checked) {
  if (!checked) {
    const cached = await readMenuImage(url);
    signal.throwIfAborted();
    globalThis.cmcompCount?.(cached ? "cacheHit" : "cacheMiss");
    if (cached) return cached;
  }
  // Keep warm reads independent of network work. A batch of newly filled
  // booths must not decode hundreds of full-resolution posters at once.
  if (downloading < 3) downloading++;
  else await new Promise((resolve) => waiting.push(resolve));
  const started = !signal.aborted;
  try {
    signal.throwIfAborted();
    const blob = await download(url, signal);
    if (blob) await store(url, blob, signal);
    else
      globalThis.cmcompCount?.(
        signal.aborted ? "downloadCancelled" : "downloadFailed",
      );
    return blob;
  } catch (error) {
    globalThis.cmcompCount?.(
      signal.aborted ? "downloadCancelled" : "downloadFailed",
    );
    throw error;
  } finally {
    // IntersectionObserver delivers each card's callback separately. On a
    // jump let the rest cancel before dispatching another old-screen poster.
    if (started && signal.aborted && waiting.length)
      await new Promise((resolve) => setTimeout(resolve, 0));
    const next = waiting.shift();
    if (next) next();
    else downloading--;
  }
}

// Share only the verified bytes. Automatic caching and each pack retain
// their own cancellation and storage lifetime.
const downloads = new Map();
async function download(url, signal, refresh = false) {
  signal.throwIfAborted();
  if (refresh) return fetchImage(url, signal, true);
  let job = downloads.get(url);
  if (!job) {
    const controller = new AbortController();
    job = { controller, users: 0 };
    downloads.set(url, job);
    job.promise = fetchImage(url, controller.signal).finally(() => {
      if (downloads.get(url) === job) downloads.delete(url);
    });
  }
  job.users++;
  let cancel;
  try {
    return await new Promise((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      job.promise.then(resolve, reject);
      if (signal.aborted) cancel();
    });
  } finally {
    signal.removeEventListener("abort", cancel);
    if (--job.users === 0 && downloads.get(url) === job) {
      downloads.delete(url);
      job.controller.abort();
    }
  }
}

async function fetchImage(url, signal, refresh = false) {
  const source = new URL(url);
  if (
    source.hostname === "pbs.twimg.com" &&
    source.pathname.startsWith("/media/") &&
    /^(?:thumb|small|medium|\d+x\d+)$/.test(source.searchParams.get("name"))
  )
    source.searchParams.set("name", "large");
  const response = await fetch(source.href, {
    cache: refresh ? "no-cache" : "default",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  });
  const limit = 24 * 1024 * 1024;
  const type = response.headers.get("content-type")?.split(";")[0].trim();
  if (
    !raster.test(type) ||
    !response.ok ||
    Number(response.headers.get("content-length")) > limit
  ) {
    await response.body?.cancel();
    return;
  }
  const chunks = [];
  let bytes = 0;
  const reader = response.body?.getReader();
  if (!reader) return;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      return;
    }
    chunks.push(value);
  }
  if (!bytes) return;
  return verifiedImage(new Blob(chunks, { type }));
}

export async function verifiedImage(blob) {
  if (!blob.size || blob.size > 24 * 1024 * 1024 || !raster.test(blob.type))
    return;
  if (globalThis.Image?.prototype.decode) {
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    try {
      await img.decode();
    } finally {
      URL.revokeObjectURL(img.src);
    }
  }
  return blob;
}

function ensure(url, consumer, checked = false) {
  if (!url) return Promise.resolve();
  if (!globalThis.indexedDB || !menuCachePolicy().enabled)
    return readMenuImage(url);
  let job = flight.get(url);
  if (!job) {
    const controller = new AbortController();
    job = { controller, users: 0 };
    job.promise = load(
      url,
      AbortSignal.any([generation.signal, controller.signal]),
      checked,
    )
      .catch(() => undefined)
      .finally(() => {
        if (flight.get(url) === job) flight.delete(url);
      });
    flight.set(url, job);
  }
  // A virtual card can disappear before its poster gets a network slot.
  // Keep shared downloads alive for other cards and explicit cache requests.
  job.users++;
  if (!consumer) return job.promise;
  const release = () => {
    if (--job.users === 0 && flight.get(url) === job) {
      flight.delete(url);
      job.controller.abort();
    }
  };
  consumer.addEventListener("abort", release, { once: true });
  return job.promise.finally(() =>
    consumer.removeEventListener("abort", release),
  );
}

export async function cacheMenuImage(value) {
  return !!(await ensure(remote(value)));
}

export async function storedMenuImages() {
  if (!globalThis.indexedDB) return [];
  return transaction("readwrite", (images, sizes, totals) =>
    trim(images, sizes, totals, undefined, true),
  ).catch(() => []);
}
export async function clearMenuCache() {
  generation.abort();
  generation = new AbortController();
  flight.clear();
  if (!globalThis.indexedDB) return;
  await transaction("readwrite", (images, sizes, totals) => {
    images.clear();
    sizes.clear();
    totals.clear();
  });
}

// Pass a DOM ref on long lists. Leave src unset until the local lookup
// finishes so a broken network cannot race an already stored image.
export function useMenuImage(
  value,
  ref,
  automatic = true,
  { releaseDistant = false, side = 0 } = {},
) {
  const local = releaseDistant && /^blob:/i.test(value);
  const url = local ? value : remote(value);
  const [resolved, set] = useState();
  useEffect(() => {
    if (!url) return;
    let live = true,
      object,
      observer;
    set(undefined);
    function revoke() {
      if (object) URL.revokeObjectURL(object);
      object = undefined;
    }
    function display(blob) {
      if (blob) {
        try {
          object = URL.createObjectURL(blob);
        } catch {
          // The browser can still display the original remote URL.
        }
      }
      set({ url, src: object || url });
    }
    if (releaseDistant && ref?.current) {
      const element = ref.current;
      const image = element.matches("img")
        ? element
        : element.querySelector('img[data-side="' + side + '"]');
      if (!image) return;
      const stop = observeCatalogImage(
        image,
        async (signal, enqueue) => {
          // Offline packs and warm posters never wait for a network slot.
          const cached = local
            ? undefined
            : automatic
              ? await readMenuImage(url).catch(() => undefined)
              : await readCatalogCut(url);
          if (signal.aborted) return;
          if (!local)
            globalThis.cmcompCount?.(cached ? "cacheHit" : "cacheMiss");
          const lane = local || cached ? "local" : automatic ? "poster" : "cut";
          enqueue(lane, async (visible) => {
            const blob =
              lane === "poster"
                ? await ensure(url, signal, true).catch(() => undefined)
                : cached;
            if (signal.aborted) return;
            return showCatalogImage(image, signal, visible, () =>
              display(blob),
            );
          });
        },
        () => {
          revoke();
          set(undefined);
        },
      );
      return () => {
        stop();
        revoke();
      };
    }
    if (local) return;
    async function loadVisible() {
      observer?.disconnect();
      const blob = await (automatic ? ensure(url) : readMenuImage(url, false));
      if (live) display(blob);
    }
    if (ref?.current && globalThis.IntersectionObserver) {
      observer = new IntersectionObserver((entries) => {
        if (live && entries.at(-1).isIntersecting) loadVisible();
      });
      observer.observe(ref.current);
    } else loadVisible();
    return () => {
      live = false;
      observer?.disconnect();
      revoke();
    };
  }, [url, ref, automatic, releaseDistant, side, local, value]);
  return url ? (resolved?.url === url ? resolved.src : undefined) : value;
}

// Resume only missing URLs. A refresh never replaces a working copy with a
// failed response. Reconcile references only after every worker has stopped.
export async function updateTrip(
  workspace,
  {
    starred,
    refresh,
    signal: caller,
    progress,
    onInterrupted,
    deferPrune,
    retry,
    selectedBooths,
    scopeId,
  },
) {
  const stop = new AbortController();
  const signal = AbortSignal.any([caller, stop.signal]);
  const owner = scopeId ?? workspace.id;
  if (!owner || (scopeId != null && !Array.isArray(selectedBooths)))
    throw Error("无法读取图片缓存");
  const selected = tripImages(workspace, starred, selectedBooths);
  // A saved snapshot owns just its selection. Ordinary workspace updates
  // keep all current links, including those outside the active filter.
  const all =
    scopeId == null && (starred || selectedBooths)
      ? tripImages(workspace)
      : selected;
  const stored = new Set(await packKeys());
  const targets = retry
    ? selected.filter((url) => retry.has(url) || !stored.has(url))
    : selected;
  const remaining = new Set(
    refresh || retry ? targets : targets.filter((url) => !stored.has(url)),
  );
  const failures = new Set();
  let done = 0,
    cursor = 0;
  async function next() {
    while (cursor < targets.length) {
      signal.throwIfAborted();
      const url = targets[cursor++];
      try {
        if (refresh || !stored.has(url)) {
          const blob =
            // packKeys already ruled out this pinned image. Do not open
            // another IndexedDB transaction for each missing thumbnail.
            (!refresh && (await readUnpinnedImage(url, true))) ||
            (await download(url, signal, refresh));
          if (blob) await storePackedImage(url, blob, signal);
          else failures.add(url);
        }
        if (!failures.has(url)) remaining.delete(url);
      } catch (error) {
        signal.throwIfAborted();
        if (error.name === "QuotaExceededError") {
          stop.abort(error);
          throw error;
        }
        failures.add(url);
      }
      done++;
      if (
        done === targets.length ||
        done % Math.ceil(targets.length / 100) === 0
      )
        progress?.({ done, total: targets.length, failed: failures.size });
    }
  }
  try {
    signal.throwIfAborted();
    await setReferences(owner, all, false);
    const jobs = await Promise.allSettled([next(), next(), next()]);
    for (const job of jobs) if (job.status === "rejected") throw job.reason;
    signal.throwIfAborted();
    if (!deferPrune) await setReferences(owner, all, true);
  } catch (error) {
    // A write already in progress can commit after cancellation. Wait for
    // every worker before reporting which URLs still need a refresh.
    onInterrupted?.(remaining);
    throw error;
  }
  return failures;
}
