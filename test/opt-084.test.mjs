import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { eventKey } from "../src/events.js";

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {},
});

const prefix = "https://example.org/menu/";
const jpeg = () =>
  new Response("fixture", { headers: { "content-type": "image/jpeg" } });

test("automatic menu cache upgrades existing downloads and avoids repeated metadata scans", async (t) => {
  const existing = prefix + "old";
  await new Promise((resolve, reject) => {
    const request = indexedDB.open(eventKey("cmcomp-menu-images"), 1);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const db = request.result;
      const images = db.createObjectStore("images");
      const sizes = db.createObjectStore("sizes", { keyPath: "url" });
      images.put(new Blob(["old"], { type: "image/jpeg" }), existing);
      sizes.put({ url: existing, bytes: 3, at: Date.now() - 60000 });
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
  });
  const cache = await import("../src/menuCache.js");
  assert.deepEqual(await cache.menuCacheStats(), { count: 1, bytes: 3 });
  assert.equal(await (await cache.readMenuImage(existing)).text(), "old");

  t.mock.method(globalThis, "fetch", jpeg);
  const scans = t.mock.method(IDBObjectStore.prototype, "getAll");
  const urls = Array.from({ length: 400 }, (_, i) => prefix + i);
  const start = performance.now();
  assert.ok((await Promise.all(urls.map(cache.cacheMenuImage))).every(Boolean));
  t.diagnostic(
    `400 automatic writes in ${Math.round(performance.now() - start)} ms`,
  );
  assert.deepEqual(await cache.menuCacheStats(), { count: 401, bytes: 2803 });
  assert.equal(
    scans.mock.calls.filter((call) => call.this.name === "sizes").length,
    0,
  );
  assert.deepEqual(await cache.storedMenuImages(), [...urls, existing].sort());
  await cache.clearMenuCache();
  assert.deepEqual(await cache.menuCacheStats(), { count: 0, bytes: 0 });
});

test("parallel tabs replacing the same URL charge it once", async (t) => {
  const first = await import("../src/menuCache.js");
  await first.clearMenuCache();
  const second = await import("../src/menuCache.js?second-tab");
  const gate = Promise.withResolvers();
  let started = 0;
  t.mock.method(globalThis, "fetch", async () => {
    if (++started === 2) gate.resolve();
    await gate.promise;
    return jpeg();
  });
  await Promise.all([
    first.cacheMenuImage(prefix),
    second.cacheMenuImage(prefix),
  ]);
  assert.deepEqual(await second.menuCacheStats(), { count: 1, bytes: 7 });
  await first.clearMenuCache();
});
