import test from "node:test";
import assert from "node:assert/strict";
import Papa from "papaparse";
import {
  purchaseRows,
  purchaseCsv,
  purchasePages,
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
