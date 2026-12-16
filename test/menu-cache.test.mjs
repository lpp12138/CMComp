import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import {
  cacheMenuImage,
  clearMenuCache,
  readMenuImage,
} from "../src/menuCache.js";

const url = "https://pbs.twimg.com/media/fixture.jpg";
const image = () =>
  new Response("fixture", { headers: { "content-type": "image/jpeg" } });
test("downloaded menus survive reload without a service worker and deduplicate downloads", async (t) => {
  const get = t.mock.method(globalThis, "fetch", async () => image());
  assert.deepEqual(
    await Promise.all([cacheMenuImage(url), cacheMenuImage(url + "#page")]),
    [true, true],
  );
  const next = await import("../src/menuCache.js?reload");
  assert.equal(await (await next.readMenuImage(url)).text(), "fixture");
  assert.equal(await next.cacheMenuImage(url), true);
  assert.equal(get.mock.callCount(), 1);
  await clearMenuCache();
  assert.equal(await next.readMenuImage(url), undefined);
});
test("temporary failures are retryable and local originals are never sent", async (t) => {
  const replies = [
    new Response("unavailable"),
    new Response(null, { status: 404 }),
    image(),
  ];
  const get = t.mock.method(globalThis, "fetch", async () => replies.shift());
  for (const local of [
    "blob:fixture",
    "/media/fixture",
    "data:image/png;base64,AA==",
    "",
  ])
    assert.equal(await cacheMenuImage(local), false);
  assert.equal(get.mock.callCount(), 0);
  assert.equal(await cacheMenuImage(url), false);
  assert.equal(await cacheMenuImage(url), false);
  assert.equal(await cacheMenuImage(url), true);
  await clearMenuCache();
});
test("clearing the cache prevents a late network response from restoring it", async (t) => {
  const started = Promise.withResolvers(),
    pending = Promise.withResolvers();
  t.mock.method(globalThis, "fetch", () => {
    started.resolve();
    return pending.promise;
  });
  const job = cacheMenuImage(url);
  await started.promise;
  await clearMenuCache();
  pending.resolve(image());
  assert.equal(await job, false);
  assert.equal(await readMenuImage(url), undefined);
});
test("poster batches bound concurrent requests and drop oversized images", async (t) => {
  let active = 0,
    max = 0;
  t.mock.method(globalThis, "fetch", async (src) => {
    active++;
    max = Math.max(max, active);
    await new Promise((r) => setTimeout(r, 12));
    active--;
    return src.endsWith("oversized")
      ? new Response("invalid", {
          headers: {
            "content-type": "image/jpeg",
            "content-length": String(25 * 1024 * 1024),
          },
        })
      : image();
  });
  assert.equal(
    (
      await Promise.all(
        Array.from({ length: 8 }, (_, i) => cacheMenuImage(url + i)),
      )
    ).every(Boolean),
    true,
  );
  assert.ok(max <= 3);
  assert.equal(await cacheMenuImage(url + "oversized"), false);
  await clearMenuCache();
});
test("reject SVG and cancel oversized responses without content-length", async (t) => {
  let cancelled = false;
  const responses = [
    new Response("<svg/>", { headers: { "Content-Type": "image/svg+xml" } }),
    new Response(
      new ReadableStream({
        pull(c) {
          c.enqueue(new Uint8Array(1024 * 1024));
        },
        cancel() {
          cancelled = true;
        },
      }),
      { headers: { "Content-Type": "image/png" } },
    ),
  ];
  t.mock.method(globalThis, "fetch", async () => responses.shift());
  assert.equal(await cacheMenuImage(url), false);
  assert.equal(await cacheMenuImage(url), false);
  assert.ok(cancelled);
});
