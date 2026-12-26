import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { loadScope, removeScope, saveScope } from "../src/offlineScopes.js";
import { offlineCompletion } from "../src/offlineCompletion.js";
import { packKeys, savePack, tripImages } from "../src/offline.js";
import { updateTrip } from "../src/menuCache.js";

test("partial replacement keeps each booth's failed field through restart and cancellation, and honors shared owners", async (ctx) => {
  const base = "https://example.org/";
  const old = {
    id: "a",
    imageUrl: base + "old",
    thumbnailUrl: base + "cut#thumb",
  };
  const next = { id: "a", imageUrl: base + "new", thumbnailUrl: base + "cut2" };
  const other = { id: "b", imageUrl: base + "b" };
  const t = { id: "team", booths: [other, next] };
  const id = await saveScope(t, [old, other], "all");
  const shared = await saveScope(t, [old], "second");
  await savePack(
    id,
    new Map(
      tripImages(t, false, [old, other]).map((url) => [url, new Blob([url])]),
    ),
  );
  const controller = new AbortController();
  const run = () =>
    updateTrip(t, {
      selectedBooths: t.booths,
      signal: controller.signal,
      deferPrune: true,
      scopeId: id,
    });
  let online = false;
  ctx.mock.method(globalThis, "fetch", async (url) => {
    if (!online && url === next.imageUrl) throw Error("offline");
    return new Response(url, { headers: { "Content-Type": "image/png" } });
  });
  await saveScope(t, t.booths, "all");
  const finish = async () => {
    const result = await offlineCompletion(tripImages(t), await run());
    await saveScope(t, t.booths, "all", "all", result);
  };
  await finish();
  const { loadScope: reopen } = await import("../src/offlineScopes.js?opt081");
  assert.deepEqual((await reopen(t, id)).booths, [
    other,
    { ...next, imageUrl: old.imageUrl },
  ]);
  await removeScope(t, shared);
  assert.deepEqual(
    await packKeys(),
    [other.imageUrl, next.thumbnailUrl, old.imageUrl].sort(),
  );
  online = true;
  await finish();
  assert.deepEqual((await loadScope(t, id)).booths, t.booths);
  assert.deepEqual(await packKeys(), tripImages(t).sort());
  t.booths = [{ ...next, imageUrl: base + "changed" }];
  await saveScope(t, t.booths, "all");
  controller.abort();
  await assert.rejects(run(), { name: "AbortError" });
  assert.deepEqual((await reopen(t, id)).booths, [next]);
  await removeScope(t, id);
  assert.deepEqual(await packKeys(), []);
});
