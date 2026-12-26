import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import {
  clearPacks,
  packKeys,
  packedImage,
  setReferences,
  tripImages,
} from "../src/offline.js";
import { updateTrip } from "../src/menuCache.js";

const base = "https://example.org/";
const map = base + "map";
const cut = base + "shared";
const a = { marked: true, imageUrl: base + "a", thumbnailUrl: cut };
const b = { imageUrl: base + "b", secondThumbnailUrl: cut + "#2" };
const t = { id: "personal", maps: { east: map }, booths: [a, b] };
const save = (scopeId, selectedBooths, options) =>
  updateTrip(t, {
    scopeId,
    selectedBooths,
    signal: new AbortController().signal,
    ...options,
  });
const image = (url) =>
  new Response(url, { headers: { "Content-Type": "image/png" } });
test.beforeEach(clearPacks);

test("scoped previews honor stars, omit unrelated images and skip empty downloads", async (ctx) => {
  assert.deepEqual(tripImages(t, true, [a, b]), [map, a.imageUrl, cut]);
  assert.deepEqual(tripImages(t, true, [b]), []);
  assert.deepEqual(tripImages(t, false, []), []);
  const privateLinks = {
    imageUrl: base + "a?token=private",
    thumbnailUrl: base + "b?X-Amz-Signature=private",
    secondThumbnailUrl: base + "c?api_key=private",
  };
  assert.deepEqual(tripImages(t, false, [privateLinks]), [map]);
  const request = ctx.mock.method(globalThis, "fetch", image);
  await save("empty", []);
  await save("empty", [b], { starred: true });
  assert.equal(request.mock.callCount(), 0);
  await assert.rejects(save("invalid", undefined));
});

test("scopes share bytes but keep independent image ownership across workspace refresh and deletion", async (ctx) => {
  const fetched = [];
  ctx.mock.method(globalThis, "fetch", async (url) => {
    fetched.push(url);
    return image(url);
  });
  await save("scope:A", [a]);
  assert.deepEqual(fetched.sort(), [map, cut, a.imageUrl].sort());
  await save("scope:B", [b]);
  assert.deepEqual(fetched.slice(3), [b.imageUrl]);
  await updateTrip(
    { id: t.id, booths: [] },
    { signal: new AbortController().signal },
  );
  assert.deepEqual(await packKeys(), [map, cut, a.imageUrl, b.imageUrl].sort());
  await setReferences("scope:A", [], true);
  assert.deepEqual(await packKeys(), [map, cut, b.imageUrl].sort());
  assert.equal(await (await packedImage(cut)).text(), cut);
  await setReferences("scope:B", [], true);
  assert.deepEqual(await packKeys(), []);
});

test("retry intersects the selected range and preserves all its other references", async (ctx) => {
  const fetched = [];
  ctx.mock.method(globalThis, "fetch", async (url) => {
    fetched.push(url);
    if (url === cut && fetched.length <= 3) throw Error("offline");
    return image(url);
  });
  const failed = await save("scope", [a]);
  assert.deepEqual([...failed], [cut]);
  failed.add(b.imageUrl);
  const updates = [];
  await save("scope", [a], {
    retry: failed,
    refresh: true,
    progress: (state) => updates.push(state),
  });
  assert.deepEqual(fetched.slice(3), [cut]);
  assert.deepEqual(updates, [{ done: 1, total: 1, failed: 0 }]);
  assert.deepEqual(await packKeys(), [map, cut, a.imageUrl].sort());
  await save("scope", [b]);
  assert.deepEqual(await packKeys(), [map, cut, b.imageUrl].sort());
});
