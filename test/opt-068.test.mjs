import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";

test("explicit refresh revalidates HTTP cache and preserves the last good menu on failure", async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => null },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
  const { updateTrip } = await import("../src/menuCache.js");
  const { packedImage } = await import("../src/offline.js");
  const url = "https://example.org/menu-068.png";
  const workspace = { id: "refresh-068", booths: [{ imageUrl: url }] };
  const load = (refresh) =>
    updateTrip(workspace, { signal: new AbortController().signal, refresh });
  const modes = [];
  let origin = "first";
  let cached;
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const { cache } = new Request(input, init);
    modes.push(cache);
    if (!cached || cache === "no-cache") {
      if (!origin) return new Response(null, { status: 503 });
      cached = origin;
    }
    return new Response(cached, { headers: { "Content-Type": "image/png" } });
  });

  assert.equal((await load(false)).size, 0);
  origin = "updated";
  assert.equal((await load(false)).size, 0);
  assert.deepEqual(modes, ["default"]);
  assert.equal(await (await packedImage(url)).text(), "first");

  assert.equal((await load(true)).size, 0);
  assert.equal(await (await packedImage(url)).text(), "updated");
  origin = null;
  assert.deepEqual(await load(true), new Set([url]));
  assert.equal(await (await packedImage(url)).text(), "updated");
  assert.deepEqual(modes, ["default", "no-cache", "no-cache"]);
});
