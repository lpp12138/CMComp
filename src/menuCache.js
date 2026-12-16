import { useEffect, useState } from "react";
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

function transaction(mode, work) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("images");
      open.result.createObjectStore("sizes", { keyPath: "url" });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction(["images", "sizes"], mode);
        tx.onabort = () => reject(tx.error);
        const result = work(tx.objectStore("images"), tx.objectStore("sizes"));
        tx.oncomplete = () => resolve(result?.());
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

export async function readMenuImage(value) {
  const url = remote(value);
  if (!url || !globalThis.indexedDB || !menuCachePolicy().enabled) return;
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
function trim(images, sizes) {
  const request = sizes.getAll();
  const kept = [];
  request.onsuccess = () => {
    const { enabled, maxMB, days } = menuCachePolicy();
    const cutoff = Date.now() - days * 86400000;
    let remaining = enabled ? maxMB * 1024 * 1024 : 0;
    for (const item of request.result.sort((a, b) => b.at - a.at)) {
      if (item.at > cutoff && item.bytes <= remaining) {
        kept.push(item);
        remaining -= item.bytes;
      } else {
        images.delete(item.url);
        sizes.delete(item.url);
      }
    }
  };
  return () => kept;
}

async function entries() {
  return globalThis.indexedDB ? transaction("readwrite", trim) : [];
}

export async function menuCacheStats() {
  const items = await entries();
  return {
    count: items.length,
    bytes: items.reduce((sum, item) => sum + item.bytes, 0),
  };
}

// Reclaim expired entries even when no new images are downloaded.
void menuCacheStats().catch(() => {});

async function store(url, blob, signal) {
  await transaction("readwrite", (images, sizes) => {
    signal.throwIfAborted();
    images.put(blob, url);
    sizes.put({ url, bytes: blob.size, at: Date.now() });
    return trim(images, sizes);
  });
}

async function load(url, signal) {
  const cached = await readMenuImage(url);
  signal.throwIfAborted();
  if (cached) return cached;
  // Keep warm reads independent of network work. A batch of newly filled
  // booths must not decode hundreds of full-resolution posters at once.
  if (downloading < 3) downloading++;
  else await new Promise((resolve) => waiting.push(resolve));
  try {
    signal.throwIfAborted();
    return await download(url, signal);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else downloading--;
  }
}

async function download(url, signal) {
  const source = new URL(url);
  if (
    source.hostname === "pbs.twimg.com" &&
    source.pathname.startsWith("/media/") &&
    /^(?:thumb|small|medium|\d+x\d+)$/.test(source.searchParams.get("name"))
  )
    source.searchParams.set("name", "large");
  const response = await fetch(source.href, {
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
  const blob = new Blob(chunks, { type });
  if (globalThis.Image?.prototype.decode) {
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    try {
      await img.decode();
    } finally {
      URL.revokeObjectURL(img.src);
    }
  }
  await store(url, blob, signal);
  return blob;
}

function ensure(url) {
  if (!url || !globalThis.indexedDB || !menuCachePolicy().enabled)
    return Promise.resolve();
  if (!flight.has(url)) {
    const signal = generation.signal;
    const job = load(url, signal)
      .catch(() => undefined)
      .finally(() => {
        if (flight.get(url) === job) flight.delete(url);
      });
    flight.set(url, job);
  }
  return flight.get(url);
}

export async function cacheMenuImage(value) {
  return !!(await ensure(remote(value)));
}

export async function storedMenuImages() {
  const items = await entries().catch(() => []);
  return items.map((item) => item.url).sort();
}
export async function clearMenuCache() {
  generation.abort();
  generation = new AbortController();
  flight.clear();
  if (!globalThis.indexedDB) return;
  await transaction("readwrite", (images, sizes) => {
    images.clear();
    sizes.clear();
  });
}

// Pass a DOM ref on long lists. Leave src unset until the local lookup
// finishes so a broken network cannot race an already stored image.
export function useMenuImage(value, ref) {
  const url = remote(value);
  const [resolved, set] = useState();
  useEffect(() => {
    if (!url) return;
    let live = true,
      object,
      observer;
    set(undefined);
    async function display() {
      observer?.disconnect();
      const blob = await ensure(url);
      if (!live) return;
      if (blob) object = URL.createObjectURL(blob);
      set({ url, src: object || url });
    }
    if (ref?.current && globalThis.IntersectionObserver) {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) display();
      });
      observer.observe(ref.current);
    } else display();
    return () => {
      live = false;
      observer?.disconnect();
      if (object) URL.revokeObjectURL(object);
    };
  }, [url, ref]);
  return url ? (resolved?.url === url ? resolved.src : undefined) : value;
}
