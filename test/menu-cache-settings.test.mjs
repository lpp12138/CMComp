import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {},
});

const {
  cacheMenuImage,
  clearMenuCache,
  menuCachePolicy,
  menuCacheStats,
  readMenuImage,
  saveMenuCachePolicy,
  storedMenuImages,
} = await import("../src/menuCache.js");

const defaults = { enabled: true, maxMB: 256, days: 180 };
const url = "https://example.org/menu.jpg";
const empty = { count: 0, bytes: 0 };
const image = () =>
  new Response("fixture", { headers: { "content-type": "image/jpeg" } });

test.afterEach(async () => {
  await clearMenuCache();
  await saveMenuCachePolicy(defaults);
});

test("cache settings survive reload and clearing only resets usage", async (t) => {
  t.mock.method(globalThis, "fetch", image);
  assert.deepEqual(menuCachePolicy(), defaults);
  const settings = { enabled: true, maxMB: 128, days: 30 };
  await saveMenuCachePolicy(settings);
  const next = await import("../src/menuCache.js?settings-reload");
  assert.deepEqual(next.menuCachePolicy(), settings);
  await cacheMenuImage(url);
  await cacheMenuImage(url + "#page");
  assert.deepEqual(await menuCacheStats(), { count: 1, bytes: 7 });
  await clearMenuCache();
  await clearMenuCache();
  assert.deepEqual(await menuCacheStats(), empty);
  assert.deepEqual(menuCachePolicy(), settings);
});

test("shorter retention purges expired downloads immediately and on later reads", async (t) => {
  t.mock.method(globalThis, "fetch", image);
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  await cacheMenuImage(url);
  now += 8 * 86400000;
  await cacheMenuImage(url + "?new");
  await saveMenuCachePolicy({ ...defaults, days: 7 });
  assert.deepEqual(await storedMenuImages(), [url + "?new"]);
  assert.equal(await readMenuImage(url), undefined);
  now += 8 * 86400000;
  assert.equal(await readMenuImage(url + "?new"), undefined);
  assert.deepEqual(await menuCacheStats(), empty);
});

test("reducing capacity keeps the newest downloads and removes old blobs", async (t) => {
  // Scale only the size metadata to avoid allocating large image buffers.
  const MB = 1024 * 1024;
  let now = Date.now();
  t.mock.method(Date, "now", () => now++);
  t.mock.method(globalThis, "fetch", image);
  const size = t.mock.getter(Blob.prototype, "size", () => 20 * MB);
  for (let i = 0; i < 4; i++) await cacheMenuImage(url + i);
  size.mock.restore();
  assert.deepEqual(await menuCacheStats(), { count: 4, bytes: 80 * MB });
  await saveMenuCachePolicy({ ...defaults, maxMB: 64 });
  assert.deepEqual(await menuCacheStats(), { count: 3, bytes: 60 * MB });
  assert.equal(await readMenuImage(url + 0), undefined);
  assert.equal(await (await readMenuImage(url + 3)).text(), "fixture");
});

test("disabling clears downloads and prevents new fetches until re-enabled", async (t) => {
  const get = t.mock.method(globalThis, "fetch", image);
  await cacheMenuImage(url);
  await saveMenuCachePolicy({ ...defaults, enabled: false });
  assert.deepEqual(await menuCacheStats(), empty);
  assert.equal(await readMenuImage(url), undefined);
  assert.equal(await cacheMenuImage(url), false);
  assert.equal(get.mock.callCount(), 1);
  await saveMenuCachePolicy(defaults);
  assert.equal(await cacheMenuImage(url), true);
  assert.equal(get.mock.callCount(), 2);
});
