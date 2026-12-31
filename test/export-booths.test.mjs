import { test } from "node:test";
import assert from "node:assert/strict";
import { paintBooths } from "../src/exportBooths.js";

async function render(rows, layers, k = 200, corporate = false) {
  const text = [],
    photos = [];
  const ctx = {
    save() {},
    restore() {},
    setTransform() {},
    fillRect() {},
    fillText(label, x) {
      text.push([label, x]);
    },
    drawImage(image) {
      photos.push(image.src);
    },
  };
  const missing = await paintBooths(
    { getContext: () => ctx },
    {
      camera: { x: 10, y: 30, k },
      size: { w: 400, h: 400 },
      layers,
      marked: new Map([["A01", rows]]),
      tables: [{ x: 10, y: 30, w: 1, h: 1, cell: { corporate }, code: "A01" }],
    },
  );
  return { text, photos, missing };
}
test("export keeps a/b metadata in the correct half and respects individual switches", async () => {
  const rows = [
    {
      space: "A01b",
      day: 1,
      name: "乙",
      team: true,
      seen: true,
      progress: "queued",
    },
    {
      space: "A01a",
      day: 1,
      name: "甲",
      marked: true,
      quantity: 12,
      owner: "A",
      note: "签名",
      progress: "bought",
    },
  ];
  const { text } = await render(rows, {
    numbers: true,
    ab: true,
    names: true,
    team: true,
    seen: true,
    star: true,
    qty: true,
    editor: true,
    note: true,
    progress: true,
  });
  assert.deepEqual(text, [
    ["A01a", 150],
    ["★×12", 150],
    ["已购买", 150],
    ["甲", 150],
    ["A · 签名", 150],
    ["A01b", 250],
    ["✓●", 250],
    ["在排", 250],
    ["乙", 250],
  ]);
  assert.deepEqual((await render(rows, { names: true })).text, [
    ["甲", 150],
    ["乙", 250],
  ]);
  assert.deepEqual(
    (await render(rows, { numbers: true, ab: true, qty: true }, 24)).text,
    [
      ["01a", 194],
      ["×12", 194],
    ],
  );
});
test("double cuts tolerate failed images, and company menus follow their own switches", async (t) => {
  const original = globalThis.Image;
  t.after(() => {
    if (original === undefined) delete globalThis.Image;
    else globalThis.Image = original;
  });
  globalThis.Image = class {
    naturalWidth = 56;
    naturalHeight = 80;
    set src(url) {
      assert.equal(this.crossOrigin, "anonymous");
      this.url = url;
      if (url === "missing") this.onerror();
      else this.onload();
    }
    get src() {
      return this.url;
    }
  };
  const rows = [
    {
      space: "A01ab",
      day: 1,
      thumbnailUrl: "cut",
      secondThumbnailUrl: "missing",
      imageUrl: "menu",
    },
  ];
  assert.deepEqual(
    await render(rows, { thumbnails: true, ab: true, numbers: true }),
    { text: [["A01ab", 200]], photos: ["cut"], missing: 1 },
  );
  assert.deepEqual((await render(rows, { thumbnails: true }, 63)).photos, []);
  assert.deepEqual(
    (await render(rows, { companyMenus: true }, 200, true)).photos,
    [],
  );
  assert.deepEqual(
    (await render(rows, { companyMenus: true, companies: true }, 200, true))
      .photos,
    ["menu"],
  );
});

test("marked-only numbers respect separate a/b marks without hiding neighbor names", async () => {
  const rows = [
    { space: "A01a", name: "First", day: 1, catalog: true, marked: true },
    { space: "A01b", name: "Second", day: 1, catalog: true },
  ];
  const layers = { markedNumbers: true, numbers: true, names: true, ab: true };
  assert.deepEqual(
    (await render(rows, layers)).text.map(([s]) => s),
    ["A01a", "First", "Second"],
  );
  assert.deepEqual(
    (await render(rows, { ...layers, markedNumbers: false })).text.map(
      ([s]) => s,
    ),
    ["A01a", "First", "A01b", "Second"],
  );
});

test("map progress reflects item counts and preserves explicit queue and note states", async () => {
  const row = { day: 1, space: "A01a", catalog: true, hasItems: true };
  for (const [progress, remaining, expected] of [
    ["pending", 0, "已购买"],
    ["bought", 1, "未购买"],
    ["queued", 0, "已购买"],
    ["queued", 1, "在排"],
    ["queued", undefined, "在排"],
    ["other", 0, "已购买"],
    ["other", 1, "其他"],
    ["other", undefined, "其他"],
    ["bought", undefined, "已购买"],
  ]) {
    const booth = Object.freeze({ ...row, progress, remaining });
    assert.deepEqual((await render([booth], { progress: true })).text, [
      [expected, 150],
    ]);
  }
  const empty = { ...row, hasItems: false, remaining: 0, team: true };
  assert.deepEqual((await render([empty], { progress: true })).text, [
    ["未购买", 150],
  ]);
});
