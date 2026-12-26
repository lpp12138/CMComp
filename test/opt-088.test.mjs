import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { clearPacks, savePack } from "../src/offline.js";
import { updateTrip } from "../src/menuCache.js";
import { offlineCompletion } from "../src/offlineCompletion.js";

const a = "https://example.org/a.png";
const b = "https://example.org/b.png";
const c = "https://example.org/c.png";
const save = (url) => savePack("scope", new Map([[url, new Blob(["img"])]]));

test.beforeEach(clearPacks);

test("retry downloads a newly added image and skips an unaffected cached image", async (t) => {
  await save(c);
  const requested = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requested.push(url);
    return new Response("img", { headers: { "Content-Type": "image/png" } });
  });
  const links = [a, b, c];
  const booths = links.map((imageUrl) => ({ imageUrl }));
  const signal = new AbortController().signal;
  const failed = await updateTrip(
    { id: "book", booths },
    {
      selectedBooths: booths,
      scopeId: "scope",
      refresh: true,
      retry: new Set([a]),
      signal,
    },
  );
  const result = await offlineCompletion(links, failed, signal);
  assert.deepEqual(requested.sort(), [a, b]);
  assert.deepEqual(result.saved, new Set(links));
  assert.equal(result.failures.size, 0);
});

test("a successful retry cannot hide new or removed images", async () => {
  await save(a);
  await save(c);
  const result = await offlineCompletion([a, b], new Set());
  assert.deepEqual(result.saved, new Set([a, c]));
  assert.deepEqual(result.failures, new Set([b]));
  await save(b);
  assert.equal((await offlineCompletion([a, b], new Set())).failures.size, 0);
  await clearPacks();
  assert.deepEqual(
    (await offlineCompletion([a, b], new Set())).failures,
    new Set([a, b]),
  );
});

test("failed refresh keeps a cached image retryable only in its scope", async () => {
  await save(a);
  const failed = new Set([a, c]);
  const result = await offlineCompletion([a, b], failed);
  assert.deepEqual(result.saved, new Set([a]));
  assert.deepEqual(result.failures, new Set([a, b]));
  assert.deepEqual(failed, new Set([a, c]));
});

test("cancellation during the final read prevents success", async () => {
  const controller = new AbortController();
  const check = offlineCompletion([], new Set(), controller.signal);
  controller.abort();
  await assert.rejects(check, { name: "AbortError" });
});

test("a failed final cache read cannot report success", async (t) => {
  t.mock.method(IDBObjectStore.prototype, "getAllKeys", () => {
    throw Error("read failed");
  });
  await assert.rejects(offlineCompletion([a], new Set()), /read failed/);
});
