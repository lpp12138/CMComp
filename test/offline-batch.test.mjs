import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { clearPacks, packKeys, savePack } from "../src/offline.js";
import { updateTrip } from "../src/menuCache.js";

const book = {
  id: "local",
  booths: Array.from({ length: 60 }, (_, i) => ({
    imageUrl: "https://example.org/image/" + i,
  })),
};
const image = () =>
  new Response("fixture", { headers: { "Content-Type": "image/png" } });
const load = (options) =>
  updateTrip(book, { signal: new AbortController().signal, ...options });

test.beforeEach(clearPacks);

test("quota exhaustion stops the entire queue and retains previous downloads", async (t) => {
  const url = book.booths[0].imageUrl;
  await savePack(book.id, new Map([[url, await image().blob()]]));
  const put = IDBObjectStore.prototype.put;
  let full = false;
  t.mock.method(IDBObjectStore.prototype, "put", function (...args) {
    if (this.name === "images" && !full) {
      full = true;
      throw new DOMException("storage full", "QuotaExceededError");
    }
    return put.apply(this, args);
  });
  const request = t.mock.method(globalThis, "fetch", async () => image());
  await assert.rejects(load(), { name: "QuotaExceededError" });
  assert.ok(
    request.mock.callCount() <= 3,
    request.mock.callCount() + " downloads",
  );
  assert.deepEqual(await packKeys(), [url]);
  const before = request.mock.callCount();
  assert.equal((await load()).size, 0);
  assert.equal(request.mock.callCount() - before, book.booths.length - 1);
  assert.equal((await packKeys()).length, book.booths.length);
});

test("bulk image reads reuse the automatic cache connection and release it on deletion", async (t) => {
  const open = t.mock.method(indexedDB, "open");
  const { cacheMenuImage, readMenuImage } =
    await import("../src/menuCache.js?batch");
  const request = t.mock.method(globalThis, "fetch", async () => image());
  const urls = book.booths.map((b) => b.imageUrl);
  await Promise.all(urls.map(cacheMenuImage));
  assert.equal(request.mock.callCount(), urls.length);
  assert.ok(
    (await Promise.all(urls.map((url) => readMenuImage(url)))).every(Boolean),
  );
  const database = "cmcomp-menu-images";
  const connections = open.mock.calls.filter(
    (c) => c.arguments[0] === database,
  );
  assert.equal(connections.length, 1);
  await new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(database);
    req.onsuccess = resolve;
    req.onblocked = () => reject(Error("database remained open"));
    req.onerror = () => reject(req.error);
  });
  assert.equal(await readMenuImage(urls[0]), undefined);
});
