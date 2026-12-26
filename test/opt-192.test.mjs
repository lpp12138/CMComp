import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {} });
test.after(() => {
  if (previous) Object.defineProperty(globalThis, "localStorage", previous);
  else delete globalThis.localStorage;
});
const {
  cacheMenuImage,
  clearMenuCache,
  storedMenuImages,
  readMenuImage,
  updateTrip,
} = await import("../src/menuCache.js");
const { clearPacks, packedImage } = await import("../src/offline.js");

const url = "https://example.org/menu.png";
const book = { id: "test", booths: [{ imageUrl: url }] };
const image = (data) =>
  new Response(data, { headers: { "Content-Type": "image/png" } });

test.beforeEach(async () => {
  await clearMenuCache();
  await clearPacks();
});

async function overlap(t, { packFirst = false, refresh = false } = {}) {
  const controller = new AbortController();
  const started = Promise.withResolvers();
  const ready = Promise.withResolvers();
  const release = Promise.withResolvers();
  const signals = [];
  const timeout = setTimeout(() => {
    started.resolve();
    ready.resolve();
    release.resolve();
  }, 30000);
  // Wait for both local misses before resolving either network response.
  let misses = 0;
  globalThis.caches = {
    match() {
      if (++misses === 2) ready.resolve();
    },
  };
  t.after(() => {
    clearTimeout(timeout);
    delete globalThis.caches;
    release.resolve();
  });
  t.mock.method(globalThis, "fetch", async (_, { signal }) => {
    signals.push(signal);
    const index = signals.length;
    if (index === 1) started.resolve();
    if (refresh && index === 2) ready.resolve();
    await release.promise;
    signal.throwIfAborted();
    return image(String(index));
  });
  const load = () => cacheMenuImage(url + "#page");
  const pack = () => updateTrip(book, { signal: controller.signal, refresh });
  const first = packFirst ? pack() : load();
  await started.promise;
  const second = packFirst ? load() : pack();
  await ready.promise;
  await setImmediate();
  return {
    auto: packFirst ? second : first,
    trip: packFirst ? first : second,
    controller,
    signals,
    release: release.resolve,
  };
}

test("automatic and trip downloads share a fetch but persist independently", async (t) => {
  const { auto, trip, signals, release } = await overlap(t);
  release();
  assert.deepEqual(await Promise.all([auto, trip]), [true, new Set()]);
  assert.equal(signals.length, 1);
  assert.equal(await (await packedImage(url)).text(), "1");
  await clearPacks();
  assert.equal(await (await readMenuImage(url)).text(), "1");
});

test("clearing automatic cache leaves a pending pack download active", async (t) => {
  const { auto, trip, signals, release } = await overlap(t);
  await clearMenuCache();
  assert.equal(await auto, false);
  assert.equal(signals[0].aborted, false);
  release();
  assert.deepEqual(await trip, new Set());
  assert.equal(signals.length, 1);
  assert.equal(await (await packedImage(url)).text(), "1");
  assert.deepEqual(await storedMenuImages(), []);
});

test("cancelling the pack immediately detaches without cancelling automatic caching", async (t) => {
  const { auto, trip, controller, signals, release } = await overlap(t, {
    packFirst: true,
  });
  controller.abort();
  await assert.rejects(trip, { name: "AbortError" });
  assert.equal(signals[0].aborted, false);
  release();
  assert.equal(await auto, true);
  assert.equal(signals.length, 1);
  assert.equal(await packedImage(url), undefined);
  assert.deepEqual(await storedMenuImages(), [url]);
});

test("last cancellation aborts the request and a retry starts fresh", async (t) => {
  const { auto, trip, controller, signals, release } = await overlap(t);
  controller.abort();
  await assert.rejects(trip, { name: "AbortError" });
  await clearMenuCache();
  assert.equal(await auto, false);
  assert.equal(signals[0].aborted, true);
  release();
  assert.equal(await cacheMenuImage(url), true);
  assert.equal(signals.length, 2);
});

test("forced pack refresh bypasses the automatic request", async (t) => {
  const { auto, trip, signals, release } = await overlap(t, { refresh: true });
  release();
  assert.deepEqual(await Promise.all([auto, trip]), [true, new Set()]);
  assert.equal(signals.length, 2);
  assert.equal(await (await packedImage(url)).text(), "2");
  await clearPacks();
  assert.equal(await (await readMenuImage(url)).text(), "1");
});
