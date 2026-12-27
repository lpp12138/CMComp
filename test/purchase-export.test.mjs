import test from "node:test";
import assert from "node:assert/strict";
import Papa from "papaparse";
import {
  purchaseRows,
  purchaseCsv,
  purchasePages,
  purchaseSheets,
} from "../src/purchaseExport.js";

const t = {
  booths: [
    {
      id: "east",
      day: 1,
      hall: "东1",
      space: "ケ54b",
      name: '"A",B',
      progress: "bought",
      note: "private",
    },
    { id: "west", day: 2 },
  ],
  members: [
    { id: 1, name: "甲" },
    { id: 2, name: "乙" },
  ],
  items: [
    { boothId: "west", name: "Other day", quantity: 1, price: 100 },
    {
      boothId: "east",
      name: "新刊",
      quantity: 3,
      purchased: 1,
      requesterId: 2,
      price: 600,
      limit: 2,
      bundle: "一,二\n三",
    },
    { boothId: "east", name: "新刊", quantity: 1, requesterId: 1, price: 600 },
    { boothId: "east", name: "Free", quantity: 1, purchased: 0, price: 0 },
  ],
};

test("day list keeps requesters separate and uses explicit purchased counts before booth progress", () => {
  const rows = purchaseRows(t, 1);
  assert.deepEqual(
    rows.map((r) => [
      r.boothId,
      r.requester,
      r.purchased,
      r.remaining,
      r.subtotal,
      r.spent,
    ]),
    [
      ["east", "乙", 1, 2, 1800, 600],
      ["east", "甲", 1, 0, 600, 600],
      ["east", "", 0, 1, 0, 0],
    ],
  );
  assert.deepEqual(purchaseRows(t, 3), []);
});

test("purchase CSV keeps CJK, embedded quotes and multiline bundles without private booth data", async () => {
  const blob = purchaseCsv(purchaseRows(t, 1), (s) => "_" + s);
  assert.deepEqual(
    [...new Uint8Array(await blob.slice(0, 3).arrayBuffer())],
    [239, 187, 191],
  );
  const csv = await blob.text();
  assert.doesNotMatch(csv, /private|east|Other day/);
  const { data, errors } = Papa.parse(csv, { header: true });
  assert.deepEqual(errors, []);
  assert.equal(data.length, 3);
  assert.equal(data[0]._社团名称, '"A",B');
  assert.equal(data[0]._套装说明, "一,二\n三");
  assert.equal(data[0]._限购, "2");
  assert.equal(data[0]._已购金额, "600");
});

test("empty list has no pages, long descriptions continue without losing rows", async (tcase) => {
  const settings = { event: "C109", day: 1, tr: (s) => s };
  assert.deepEqual(await purchasePages([], settings), []);
  const pages = [];
  const c = {
    scale() {},
    fillRect(x, y) {
      if (x === 0 && y === 0) pages.push([]);
    },
    fillText(s, x, y) {
      assert.ok(y < 1169);
      pages.at(-1).push(s);
    },
    measureText: (s) => ({ width: s.length * 14 }),
  };
  const canvas = { getContext: () => c, toBlob: (cb) => cb(new Blob()) };
  globalThis.document = { createElement: () => canvas };
  tcase.after(() => {
    delete globalThis.document;
  });
  const rows = purchaseRows(t, 1);
  rows[0].bundle = "壱".repeat(2600);
  const blobs = await purchasePages(rows, settings);
  assert.equal(blobs.length, pages.length);
  assert.ok(pages.length >= 3);
  assert.equal(pages.flat().join("").match(/壱/g).length, 2600);
  assert.ok(pages.at(-1).includes("Free"));
  assert.equal(canvas.width, 0);
});

test("list sheets retain source rows across boundaries and draw independently in any order", (ctx) => {
  const options = { event: "C109", day: 1, tr: (s) => s };
  assert.deepEqual(purchaseSheets([], options), []);
  let draws = 0;
  globalThis.document = {
    createElement() {
      const text = [];
      const c = {
        measureText: (s) => ({ width: s.length * 14 }),
        scale() {
          draws++;
        },
        fillRect() {},
        fillText(s) {
          text.push(s);
        },
      };
      return { text, getContext: () => c };
    },
  };
  ctx.after(() => {
    delete globalThis.document;
  });
  const rows = purchaseRows(t, 1);
  rows[0].bundle = "壱".repeat(650);
  const sheets = purchaseSheets(rows, options);
  assert.equal(draws, 0);
  assert.equal(sheets.length, 2);
  assert.equal(sheets[0].rows.length, 1);
  assert.equal(sheets[0].rows[0], rows[0]);
  assert.equal(sheets[1].rows[0], rows[0]);
  assert.deepEqual(sheets[1].rows, rows);
  const last = sheets[1].draw(4, 6);
  const first = sheets[0].draw();
  assert.equal(first.text.at(-1), "1 / 2");
  assert.equal(last.text.at(-1), "4 / 6");
  assert.ok(!first.text.includes("Free"));
  assert.ok(last.text.includes("Free"));
  assert.notEqual(first, sheets[0].draw());
  assert.equal(first.width, 1654);
  assert.equal(first.height, 2338);
});

test("picture and text tables share rows and load only the requested sheet's unique images", async (ctx) => {
  const requested = [];
  globalThis.Image = class {
    naturalWidth = 50;
    naturalHeight = 100;
    set src(url) {
      requested.push(url);
      if (url === "empty") this.naturalWidth = 0;
      if (url === "broken") this.onerror();
      else this.onload();
    }
  };
  globalThis.document = {
    createElement() {
      const images = [],
        columns = [],
        text = [];
      const c = {
        measureText: (s) => ({ width: s.length * 14 }),
        scale() {},
        fillRect(x, y, w) {
          if (w === 1) columns.push(x);
        },
        fillText(s) {
          text.push(s);
        },
        drawImage(img, x, y, w, h) {
          images.push({ x, y, w, h });
        },
      };
      return { images, columns, text, getContext: () => c };
    },
  };
  ctx.after(() => {
    delete globalThis.document;
    delete globalThis.Image;
  });
  const opts = {
    event: "C109",
    day: 1,
    tr: (s) => s,
    booths: [
      {
        id: "east",
        thumbnailUrl: "a",
        secondThumbnailUrl: "b",
        imageUrl: "full",
      },
      { id: "west", imageUrl: "broken" },
    ],
  };
  const [, example] = purchaseRows(t, 1);
  const rows = Array.from({ length: 14 }, () => ({ ...example }));
  rows.push(
    { ...example, boothId: "west" },
    { ...example, boothId: "missing" },
  );
  rows[0].circle = "東京同人新刊販売委員会";
  const plain = purchaseSheets(rows, opts);
  const illustrated = purchaseSheets(rows, { ...opts, pictures: true });
  assert.equal(plain.length, 2);
  assert.deepEqual(
    plain.map((p) => p.rows),
    illustrated.map((p) => p.rows),
  );
  assert.equal(await plain[0].preload(), 0);
  const table = plain[0].draw();
  assert.equal(table.columns.length, 8);
  assert.deepEqual(table.images, []);
  assert.ok(table.text.includes(rows[0].circle));
  assert.deepEqual(requested, []);
  assert.deepEqual(
    await Promise.all([illustrated[0].preload(), illustrated[0].preload()]),
    [0, 0],
  );
  assert.deepEqual(requested, ["a", "b"]);
  const pics = illustrated[0].draw();
  assert.deepEqual(pics.columns, table.columns);
  assert.equal(pics.images.length, 28);
  assert.ok(!pics.text.includes(rows[0].circle));
  assert.ok(pics.text.join("").includes(rows[0].circle));
  assert.ok(pics.images.every(({ w, h }) => w * 2 === h));
  assert.equal(await illustrated[1].preload(), 2);
  assert.deepEqual(requested, ["a", "b", "broken"]);
  const missing = illustrated[1].draw();
  assert.equal(missing.text.filter((s) => s === "—").length, 2);
  assert.ok(missing.text.includes("新刊"));

  const [invalid] = purchaseSheets([example], {
    ...opts,
    pictures: true,
    booths: [{ id: "east", thumbnailUrl: "empty" }],
  });
  assert.equal(await invalid.preload(), 1);
  const placeholder = invalid.draw();
  assert.deepEqual(placeholder.images, []);
  assert.ok(placeholder.text.includes("—"));
});
