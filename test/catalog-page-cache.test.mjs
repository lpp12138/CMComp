import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { personalApi as api } from "../src/personal.js";

const row = (i, webId, base64) => ({
  day: 1,
  name: "テスト " + i,
  space: "ケ" + ((i % 50) + 1) + "a",
  ...(webId && { webId }),
  images: ["data:image/jpeg;base64," + base64],
});
const insert = (rows) =>
  api("webcatalog", "POST", { directory: true, rows }, "C109");
const read = async (url) =>
  Array.from(new Uint8Array(await (await fetch(url)).arrayBuffer()));

test("large WCID batches keep cuts distinct and still match mixed positional updates", async () => {
  for (let page = 0; page < 3; page++) {
    const rows = Array.from({ length: 100 }, (_, i) => {
      const n = page * 100 + i;
      return row(n, String(1000 + n), btoa(String.fromCharCode(page, i)));
    });
    assert.equal((await insert(rows)).matched, 100);
  }
  const initial = (await api("team")).booths;
  assert.equal(initial.length, 300);
  assert.deepEqual(await read(initial[299].thumbnailUrl), [2, 99]);
  assert.equal(
    (await insert([row(0, "1000", "A/8="), row(150, null, "AP8=")])).matched,
    2,
  );
  const next = (await api("team")).booths;
  assert.deepEqual(await read(next[0].thumbnailUrl), [3, 255]);
  assert.deepEqual(await read(next[150].thumbnailUrl), [0, 255]);
  assert.equal(next[299].thumbnailUrl, initial[299].thumbnailUrl);
});

test("legacy base64 decoder retains binary bytes and skips malformed live cuts", async (t) => {
  const method = Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64");
  if (method) {
    delete Uint8Array.fromBase64;
    t.after(() => Object.defineProperty(Uint8Array, "fromBase64", method));
  }
  const rows = [row(333, "1333", "/4AA"), row(334, "1334", "/?")];
  assert.equal((await insert(rows)).matched, 1);
  const { booths } = await api("team");
  const saved = booths.find((b) => b.webId === "1333");
  assert.deepEqual(await read(saved.thumbnailUrl), [255, 128, 0]);
  assert.equal(booths.find((b) => b.webId === "1334").thumbnailUrl, undefined);
});
