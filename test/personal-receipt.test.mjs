import "./company-fixture.mjs";
import { historyFor } from "./personal-history-fixture.mjs";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { personalApi as api } from "../src/personal.js";

const booth = { id: "b", name: "Circle", day: 1, hall: "东1", space: "A01a" };
const book = {
  id: "book",
  boothId: booth.id,
  name: "Book",
  price: 500,
  quantity: 3,
  purchased: 2,
};
const merge = (revision, items, scope = "primary") =>
  api("sync-purchases", "POST", {
    scope,
    active: () => true,
    remote: {
      revision,
      history: historyFor(revision),
      booths: items.length ? [booth] : [],
      items,
    },
  });

const empty = await api("backup");
test.beforeEach(async () => {
  await api("restore", "POST", empty);
  await merge(1, [book]);
});

async function undoWhileReceiptIsMissing() {
  await api("items/book", "PATCH", { purchased: 0 });
  const { upload } = await merge(1, [book]);
  assert.deepEqual(upload.items, [{ ...book, purchased: 0 }]);
  // The server committed the POST, but the device never received the ACK.
  await api("items/book", "PATCH", { purchased: 2 });
  return upload.items;
}

test("undoing an existing purchase edit after a lost receipt survives retry", async () => {
  const submitted = await undoWhileReceiptIsMissing();
  const next = await merge(2, submitted);
  assert.deepEqual(next.items, [book]);
  assert.deepEqual(next.upload.items, [book]);
  assert.equal(next.upload.revision, 2);
  assert.equal((await api("team")).items[0].purchased, 2);
});

test("a later server edit after a lost receipt cannot silently undo a purchase", async () => {
  const [submitted] = await undoWhileReceiptIsMissing();
  const newer = { ...submitted, price: 700 };
  await assert.rejects(merge(3, [newer]), { code: "PURCHASE_CONFLICT" });
  const [local] = (await api("team")).items;
  assert.equal(local.purchased, 2);
  assert.equal(local.price, 500);
  await assert.rejects(merge(3, [newer]), { code: "PURCHASE_CONFLICT" });
});

test("a lost deletion receipt cannot erase a purchase restored through another identity", async () => {
  await api("items/book", "DELETE");
  const { upload } = await merge(1, [book]);
  assert.deepEqual(upload.items, []);
  // Restoring another identity reintroduces the same ID without discarding
  // the first identity's baseline, unlike a full local backup restore.
  await merge(1, [book], "secondary");
  const next = await merge(2, upload.items);
  assert.deepEqual(next.items, [book]);
  assert.deepEqual(next.upload.items, [book]);
  assert.equal((await api("team")).items[0].purchased, 2);
});

test("a later purchase restoring the original count cannot be cleared by a stale retry", async () => {
  await api("items/book", "PATCH", { purchased: 0 });
  const { upload } = await merge(1, [book]);
  assert.equal(upload.items[0].purchased, 0);
  // Revision 2 accepted our write. A second device recorded two at revision 3.
  await assert.rejects(merge(3, [book]), { code: "PURCHASE_CONFLICT" });
});
