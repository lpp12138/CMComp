import { useEffect, useState } from "react";
import { eventKey } from "./events.js";

// Keep downloaded menus separate from uploaded originals and team data.
// No service worker is required (including in the native web views).
const database = eventKey("cmcomp-menu-images");
const raster = /^image\/(png|jpeg|webp|gif|avif)$/i;
const maxBytes = 256 * 1024 * 1024;
const flight = new Map();
const waiting = [];
let downloading = 0;
let generation = new AbortController();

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
        const request = work(tx.objectStore("images"), tx.objectStore("sizes"));
        tx.oncomplete = () => resolve(request?.result);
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
  if (!url || !globalThis.indexedDB) return;
  const blob = await transaction("readonly", (images) => images.get(url)).catch(
    () => undefined,
  );
  if (raster.test(blob?.type)) return blob;
}

async function store(url, blob, signal) {
  await transaction("readwrite", (images, sizes) => {
    signal.throwIfAborted();
    images.put(blob, url);
    sizes.put({ url, bytes: blob.size, at: Date.now() });
    // Never scan or deserialize the blobs themselves to enforce the limit.
    const request = sizes.getAll();
    request.onsuccess = () => {
      let total = 0;
      for (const item of request.result.sort((a, b) => b.at - a.at)) {
        total += item.bytes;
        if (total > maxBytes || item.at < Date.now() - 180 * 86400000) {
          images.delete(item.url);
          sizes.delete(item.url);
        }
      }
    };
  });
}

async function load(url, signal) {
  const cached = await readMenuImage(url);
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
  if (!url || !globalThis.indexedDB) return Promise.resolve();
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
  if (!globalThis.indexedDB) return [];
  return transaction("readonly", (_, sizes) => sizes.getAllKeys()).catch(
    () => [],
  );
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
