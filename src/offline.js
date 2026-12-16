import { eventKey } from "./events.js";
// Uploaded media and catalog cuts are already persisted in IndexedDB. Never
// store object URLs, post links, or service endpoints in the trip download.
export function tripImages(team, markedOnly = false) {
  const remote = new Set();
  const local = new Set();
  function add(value) {
    if (!value) return;
    if (/^(blob|data):/.test(value)) {
      local.add(value);
      return;
    }
    const url = URL.parse(value, globalThis.location?.href);
    if (
      !url ||
      !/^https?:$/.test(url.protocol) ||
      /(^|\/)api\//.test(url.pathname)
    )
      return;
    url.hash = "";
    remote.add(url.href);
  }
  for (const url of Object.values(team.maps || {})) add(url);
  for (const b of team.booths) {
    if (markedOnly && !b.marked) continue;
    add(b.imageUrl);
    add(b.thumbnailUrl);
    add(b.secondThumbnailUrl);
  }
  return { remote: [...remote], local: local.size };
}

export async function tripCache() {
  const worker = navigator.serviceWorker?.controller;
  if (!worker || !globalThis.caches)
    throw Error("离线服务尚未就绪，请联网后重新打开网站。");
  return caches.open(
    eventKey("cmcomp-images-v1:" + new URL(".", worker.scriptURL).pathname),
  );
}

// Personal and team packs may reference the same URL. Keep one response per
// event and record the links still used by each workspace in a separate cache.
export async function packIndex() {
  const worker = navigator.serviceWorker?.controller;
  if (!worker || !globalThis.caches)
    throw Error("离线服务尚未就绪，请联网后重新打开网站。");
  const scope = new URL(".", worker.scriptURL);
  return caches.open(eventKey("cmcomp-packs-v1:" + scope.pathname));
}
export async function packReferences(index, key, links) {
  await index.put(key, Response.json(links));
  const keep = new Set(links);
  for (const entry of await index.keys()) {
    if (entry.url === key) continue;
    const response = await index.match(entry);
    if (response) for (const url of await response.json()) keep.add(url);
  }
  return keep;
}

export async function storedImages(cache) {
  return new Set((await cache.keys()).map((r) => r.url));
}

// A cross-origin opaque response has no readable status or type. Load it
// through the controlling service worker before accepting it as an image.
function verifyImage(url, signal) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const finish = (error) => {
      signal.removeEventListener("abort", cancel);
      img.onload = img.onerror = null;
      if (error) {
        img.removeAttribute("src");
        reject(error);
      } else resolve();
    };
    const cancel = () => finish(signal.reason);
    signal.throwIfAborted();
    signal.addEventListener("abort", cancel, { once: true });
    img.onload = () => finish();
    img.onerror = () => finish(Error("链接无法显示图片"));
    img.referrerPolicy = "no-referrer";
    img.src = url;
  });
}

export async function saveImage(cache, url, signal, verify = verifyImage) {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
  const options = {
    signal: timeout,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "reload",
  };
  const res = await fetch(url, options).catch((err) => {
    timeout.throwIfAborted();
    if (new URL(url).origin === location.origin) throw err;
    return fetch(url, { ...options, mode: "no-cors" });
  });
  if (
    res.type !== "opaque" &&
    (!res.ok || !res.headers.get("content-type")?.startsWith("image/"))
  )
    throw Error("无法下载图片");
  timeout.throwIfAborted();
  // A unique URL forces the decoder to read this response, even when the
  // original URL is already in the browser's decoded-image cache.
  if (res.type === "opaque") {
    const probe = new URL(
      ".cmcomp-probe-" + crypto.randomUUID(),
      navigator.serviceWorker.controller.scriptURL,
    ).href;
    await cache.put(probe, res.clone());
    try {
      await verify(probe, timeout);
    } finally {
      await cache.delete(probe, { ignoreVary: true });
    }
  } else {
    const probe = URL.createObjectURL(await res.clone().blob());
    try {
      await verify(probe, timeout);
    } finally {
      URL.revokeObjectURL(probe);
    }
  }
  timeout.throwIfAborted();
  await cache.put(url, res);
}

export async function updateTrip({
  cache,
  urls,
  keep,
  signal,
  refresh = false,
  progress,
  save = saveImage,
}) {
  const stored = await storedImages(cache);
  const desired = new Set(keep);
  const count = { done: 0, total: urls.length, failed: 0, available: 0 };
  let cursor = 0;
  const work = new AbortController();
  const cancellation = AbortSignal.any([signal, work.signal]);
  async function next() {
    while (cursor < urls.length) {
      cancellation.throwIfAborted();
      const url = urls[cursor++];
      try {
        if (refresh || !stored.has(url)) await save(cache, url, cancellation);
        count.available++;
      } catch (error) {
        cancellation.throwIfAborted();
        if (error.name === "QuotaExceededError") {
          work.abort(Error("设备存储空间不足，请清除不需要的缓存。"));
          cancellation.throwIfAborted();
        }
        if (stored.has(url)) count.available++;
        count.failed++;
      }
      count.done++;
      progress?.({ ...count });
    }
  }
  // A completed image survives a stopped download. Re-running resumes missing
  // entries. Drop links no longer in the library only after finishing the pass.
  const jobs = await Promise.allSettled([next(), next(), next()]);
  for (const job of jobs) if (job.status === "rejected") throw job.reason;
  cancellation.throwIfAborted();
  for (const url of stored) {
    signal.throwIfAborted();
    if (!desired.has(url)) await cache.delete(url, { ignoreVary: true });
  }
  return count;
}
