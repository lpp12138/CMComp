import "./company-fixture.mjs";
import { historyFor } from "./personal-history-fixture.mjs";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { personalApi as api } from "../src/personal.js";

const booth = {
  id: "remote",
  webId: "123",
  name: "Circle",
  day: 1,
  hall: "东1",
  space: "A01a",
};
const book = {
  id: "book",
  boothId: "remote",
  name: "Book",
  price: 500,
  quantity: 2,
  limit: 3,
  bundle: "B",
};
const merge = (revision, items, scope = "a") =>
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
test.beforeEach(() => api("restore", "POST", empty));

test("private purchases reuse local favorites, preserve local media fields and merge offline edits", async () => {
  const local = await api("booths", "POST", {
    ...booth,
    id: undefined,
    note: "private",
    marked: true,
  });
  assert.notEqual(local.id, booth.id);
  assert.equal((await merge(1, [book])).upload, null);
  const state = await api("team");
  assert.equal(state.booths.length, 1);
  assert.equal(state.booths[0].note, "private");
  assert.equal(state.items[0].boothId, local.id);
  await api("items/book", "PATCH", { quantity: 3 });
  const { upload, items } = await merge(2, [
    { ...book, price: 600, purchased: 1 },
  ]);
  assert.deepEqual(upload.items, [
    { ...book, quantity: 3, price: 600, purchased: 1 },
  ]);
  assert.equal(upload.booths[0].note, undefined);
  await api("sync-purchases", "POST", {
    scope: "a",
    active: () => true,
    parentVersion: historyFor(2)[0],
    ack: { revision: 3, version: historyFor(3)[0], items },
  });
  assert.equal((await merge(4, [])).upload, null);
  assert.equal((await api("team")).items.length, 0);
  assert.equal((await api("team")).booths.length, 1);
});

test("offline removal survives concurrent additions and does not leak between identities", async () => {
  await merge(1, [book], "b");
  await api("items/book", "DELETE");
  const addition = { ...book, id: "new" };
  const next = await merge(2, [book, addition], "b");
  assert.deepEqual(next.upload.items, [addition]);
  assert.equal((await merge(2, [book, addition], "c")).upload, null);
  assert.equal((await api("team")).items.length, 2);
  await assert.rejects(
    api("sync-purchases", "POST", {
      scope: "c",
      active: () => false,
      remote: { revision: 3, items: [], booths: [] },
    }),
  );
  assert.equal((await api("team")).items.length, 2);
});

test("an older server backup cannot wipe local purchases", async () => {
  await merge(6, [book], "rollback");
  await assert.rejects(merge(0, [], "rollback"), { code: "PURCHASE_CONFLICT" });
  assert.equal((await api("team")).items.length, 1);
});

test("losing the first POST receipt does not undo a subsequent offline removal", async () => {
  const { id } = await api("booths", "POST", booth);
  const item = await api("items", "POST", {
    boothId: id,
    name: "A",
    quantity: 2,
    price: 500,
  });
  const { upload } = await merge(0, []);
  await api("items/" + item.id, "DELETE");
  const next = await api("sync-purchases", "POST", {
    scope: "a",
    active: () => true,
    remote: { ...upload, revision: 1 },
  });
  assert.deepEqual(next.upload.items, []);
});

test("a divergent backup requires an explicit choice and leaves the original intact", async () => {
  await merge(4, [book]);
  await api("items/book", "PATCH", { quantity: 4 });
  let conflicts;
  await assert.rejects(merge(1, [book], "second"), (err) => {
    conflicts = err.conflicts;
    return err.code === "PURCHASE_CONFLICT";
  });
  assert.equal((await api("team")).items[0].quantity, 4);
  const keep = await api("sync-purchases", "POST", {
    scope: "second",
    choice: { side: "local", conflicts },
    active: () => true,
    remote: { revision: 1, items: [book], booths: [booth] },
  });
  assert.equal(keep.upload.items[0].quantity, 4);
});

test("a restored server reusing the same revision cannot silently delete local items", async () => {
  await merge(6, [book]);
  await assert.rejects(merge(6, []), { code: "PURCHASE_CONFLICT" });
  assert.equal((await api("team")).items.length, 1);
});

test("whole-booth purchases are sent as effective quantities and undo is synced", async () => {
  await merge(1, [book]);
  await api("booths/remote", "PATCH", { progress: "bought" });
  const first = await merge(1, [book]);
  assert.equal(first.upload.items[0].purchased, 2);
  await api("sync-purchases", "POST", {
    scope: "a",
    active: () => true,
    parentVersion: historyFor(1)[0],
    ack: { revision: 2, version: historyFor(2)[0], items: first.items },
  });
  await api("booths/remote", "PATCH", { progress: "pending" });
  assert.deepEqual((await merge(2, first.items)).upload.items, [book]);
});

test("private sync never serializes nested values from imported optional fields", async () => {
  await merge(1, [book]);
  await api("items/book", "PATCH", { bundle: { privateNote: "local only" } });
  await assert.rejects(merge(1, [book]), /个人清单同步失败/);
});

for (const buyingLocal of [false, true]) {
  test(`reducing 3 to 1 conflicts with 2 bought on the ${buyingLocal ? "device" : "server"}`, async () => {
    const plan = { ...book, quantity: 3 };
    const reduced = { ...plan, quantity: 1 };
    const bought = { ...plan, purchased: 2 };
    await merge(1, [plan]);
    await api(
      "items/book",
      "PATCH",
      buyingLocal ? { purchased: 2 } : { quantity: 1 },
    );
    const remote = buyingLocal ? reduced : bought;
    const original = (await api("team")).items;
    let conflicts;
    await assert.rejects(merge(2, [remote]), (err) => {
      conflicts = err.conflicts;
      return err.code === "PURCHASE_CONFLICT";
    });
    assert.deepEqual((await api("team")).items, original);
    await assert.rejects(merge(2, [remote]), { code: "PURCHASE_CONFLICT" });
    const resolve = (row) =>
      api("sync-purchases", "POST", {
        scope: "a",
        active: () => true,
        choice: { side: buyingLocal ? "local" : "server", conflicts },
        remote: {
          revision: 2,
          history: historyFor(2),
          items: [row],
          booths: [booth],
        },
      });
    await assert.rejects(resolve({ ...remote, price: 900 }), {
      code: "PURCHASE_CONFLICT",
    });
    const result = await resolve(remote);
    assert.deepEqual(result.items, [bought]);
    if (buyingLocal) assert.deepEqual(result.upload.items, [bought]);
    else assert.equal(result.upload, null);
  });
}
