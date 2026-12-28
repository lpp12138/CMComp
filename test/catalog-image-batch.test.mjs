import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { savePack, tripImageCache } from "../src/offline.js";
import { readCatalogCut as read } from "../src/menuCache.js";

test("catalog cuts share a pack transaction and skip absent legacy storage", async (t) => {
  const urls = Array.from(
    { length: 24 },
    (_, i) => "https://cuts.invalid/" + i,
  );
  await savePack("fixture", new Map([[urls[4], new Blob(["pinned"])]]));
  const tx = t.mock.method(IDBDatabase.prototype, "transaction");
  let legacy = false;
  globalThis.caches = {
    has: t.mock.fn(async (name) => legacy && name === tripImageCache),
    match: t.mock.fn(async () =>
      legacy
        ? new Response("legacy", { headers: { "content-type": "image/png" } })
        : undefined,
    ),
  };
  t.after(() => delete globalThis.caches);
  const found = await Promise.all([...urls, urls[4]].map(read));
  const reads = tx.mock.calls.filter((c) =>
    c.this.name.startsWith("cmcomp-trips"),
  );
  t.diagnostic(
    `pack transactions ${reads.length}, legacy lookups ${caches.match.mock.callCount()}`,
  );
  assert.equal(await found[4].text(), "pinned");
  assert.equal(found[0], undefined);
  assert.equal(reads.length, 1);
  assert.equal(caches.has.mock.callCount(), 1);
  assert.equal(caches.match.mock.callCount(), 0);
  assert.equal(found.at(-1), found[4]);

  legacy = true;
  const next = await Promise.all([urls[0], urls[0], urls[4]].map(read));
  assert.equal(await next[0].text(), "legacy");
  assert.equal(await next[2].text(), "pinned");
  assert.equal(caches.match.mock.callCount(), 1);
});
