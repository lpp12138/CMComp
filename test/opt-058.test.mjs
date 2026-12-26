import assert from "node:assert/strict";
import test from "node:test";
import { scanMenusAI } from "../src/menuSearch.js";

const image = (name) => "https://pbs.twimg.com/media/" + name + ".jpg";
const post = (handle, images = [], verified = true) => ({
  handle,
  menuUrl: "https://x.com/" + handle + "/status/123",
  text: "C109 お品書き",
  verified,
  images,
});
const scan = (handles, posts, read) =>
  scanMenusAI(
    handles.map((id) => ({ id, socialUrl: "https://x.com/" + id })),
    "C109",
    { base: "https://api.deepseek.com/v1", key: "fixture", model: "deepseek-v4-pro" },
    undefined,
    async (tool) => (tool === "menus" ? posts : { text: "[]" }),
    read,
  );

test("verified text-only X hit can recover images from the same profile status", async () => {
  const handle = "recover058";
  const original = post(handle);
  const [row] = await scan([handle], [original], async () => [
    { id: handle, candidates: [post(handle, [image("cover")])] },
  ]);
  assert.deepEqual(row.candidates.map((p) => p.images), [[image("cover")]]);
  assert.deepEqual(original.images, []);
});

test("same author and status merge only verified images in stable order", async () => {
  const a = "first058", b = "other058";
  const [first, other] = await scan([a, b], [
    post(a, [image("untrusted")], false),
    post(a, [image("cover")]),
    post(a, [image("cover"), image("back")]),
    post(b, [image("other")]),
    post(a, [image("unknown")], false),
  ]);
  assert.deepEqual(first.candidates.map((p) => p.images), [
    [image("cover"), image("back")],
  ]);
  assert.deepEqual(other.candidates.map((p) => p.images), [[image("other")]]);
});
