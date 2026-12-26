import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { clearPacks, packKeys, tripImages } from "../src/offline.js";
import {
  cacheMenuImage,
  clearMenuCache,
  readMenuImage,
  updateTrip,
} from "../src/menuCache.js";
import { personalApi } from "../src/personal.js";

const img = "https://example.org/poster.png";
const cut = "https://example.org/cut.png";
const other = "https://example.org/other.png";
const response = (data = "poster") =>
  new Response(data, { headers: { "Content-Type": "image/png" } });
const book = {
  id: "personal",
  booths: [
    {
      imageUrl: img,
      thumbnailUrl: cut,
      secondThumbnailUrl: cut + "#2",
      marked: true,
    },
    { imageUrl: other },
  ],
};
const load = (space, params = {}) =>
  updateTrip(space, { signal: new AbortController().signal, ...params });
test.beforeEach(async () => {
  await clearPacks();
  await clearMenuCache();
});

test("trip pack deduplicates AB cuts, screens out APIs, posts and uploaded media", () => {
  assert.deepEqual(
    tripImages(
      {
        ...book,
        maps: { 1: other },
        booths: [
          ...book.booths,
          {
            marked: true,
            imageUrl: "blob:x",
            menuUrl: "https://example.org/post",
            thumbnailUrl: "https://example.org/api/user",
            secondThumbnailUrl: "data:image/png;base64,",
          },
        ],
      },
      true,
    ),
    [other, img, cut],
  );
});
test("starred pack resumes, retries only failures and preserves team references", async (t) => {
  let fail = true;
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url);
    if (fail && url === cut) throw Error("offline");
    return response();
  });
  const retry = await load(book, { starred: true });
  assert.deepEqual([...retry], [cut]);
  assert.deepEqual(await packKeys(), [img]);
  fail = false;
  await load(book, { starred: true, retry });
  assert.equal(requests.length, 3);
  await load(book);
  assert.equal(requests.length, 4);
  await load({ id: "team", booths: [{ imageUrl: img }] });
  assert.equal(requests.length, 4);
  fail = true;
  assert.deepEqual([...(await load(book, { refresh: true }))], [cut]);
  assert.equal(await (await readMenuImage(cut)).text(), "poster");
  await load({ id: "personal", booths: [] });
  assert.deepEqual(await packKeys(), [img]);
  await load({ id: "team", booths: [] });
  assert.deepEqual(await packKeys(), []);
});
test("stopping leaves completed images pinned and resumes without a duplicate", async (t) => {
  const controller = new AbortController();
  const fetched = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    fetched.push(url);
    if (url !== img) await new Promise((resolve) => setTimeout(resolve, 30));
    return response();
  });
  await assert.rejects(
    load(book, {
      signal: controller.signal,
      progress: () => controller.abort(),
    }),
    { name: "AbortError" },
  );
  assert.deepEqual(await packKeys(), [img]);
  await load(book);
  assert.equal(fetched.filter((u) => u === img).length, 1);
});
test("personal JSON carries cached bytes, preserves original links and excludes team-only downloads", async (t) => {
  const empty = await personalApi("backup");
  await personalApi("booths", "POST", {
    day: 1,
    name: "Test",
    imageUrl: img,
    thumbnailUrl: cut,
  });
  t.mock.method(globalThis, "fetch", async (url) => response(url));
  await cacheMenuImage(img);
  await load({ id: "team", booths: [{ imageUrl: other }, { imageUrl: cut }] });
  const data = JSON.parse(JSON.stringify(await personalApi("backup")));
  assert.deepEqual(data.downloads.map((d) => d.url).sort(), [cut, img]);
  await clearPacks();
  await clearMenuCache();
  await personalApi("restore", "POST", empty);
  await assert.rejects(
    personalApi("restore", "POST", {
      ...data,
      downloads: [{ ...data.downloads[0], url: other }],
    }),
  );
  assert.deepEqual(await packKeys(), []);
  await personalApi("restore", "POST", data);
  assert.equal((await personalApi("team")).booths[0].imageUrl, img);
  assert.equal(await (await readMenuImage(img)).text(), img);
  assert.equal(await (await readMenuImage(cut)).text(), cut);
  assert.equal(await readMenuImage(other), undefined);
  const { downloads, ...old } = data;
  await personalApi("restore", "POST", old);
});
