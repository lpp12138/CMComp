import "./company-fixture.mjs";
import { historyFor } from "./personal-history-fixture.mjs";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { personalApi as api } from "../src/personal.js";

const booth = { id: "b", name: "Circle", day: 1, hall: "东1", space: "A01a" };
const book = { id: "a", boothId: "b", name: "Book", price: 500, quantity: 3 };
const bought = { ...book, purchased: 2 };
const merge = (revision, items, choice) =>
  api("sync-purchases", "POST", {
    scope: "private",
    active: () => true,
    remote: {
      revision,
      history: historyFor(revision),
      items,
      booths: items.length ? [booth] : [],
    },
    choice,
  });

async function blocked(revision, items, choice) {
  const original = (await api("team")).items;
  let conflicts;
  await assert.rejects(merge(revision, items, choice), (err) => {
    conflicts = err.conflicts;
    return err.code === "PURCHASE_CONFLICT";
  });
  assert.deepEqual((await api("team")).items, original);
  return conflicts;
}

const empty = await api("backup");
test.beforeEach(() => api("restore", "POST", empty));

for (const side of ["server", "local"]) {
  test(`deletion cannot silently discard a concurrent ${side} purchase`, async () => {
    await merge(1, [book]);
    const remote = side === "server" ? [bought] : [];
    if (side === "server") await api("items/a", "DELETE");
    else await api("items/a", "PATCH", { purchased: 2 });
    const conflicts = await blocked(2, remote);
    assert.deepEqual(conflicts[0][side], bought);
    assert.equal(
      conflicts[0][side === "server" ? "local" : "server"],
      undefined,
    );
    const result = await merge(2, remote, { side, conflicts });
    assert.deepEqual(result.items, [bought]);
    if (side === "local") assert.deepEqual(result.upload.items, [bought]);
    else assert.equal(result.upload, null);
  });

  test(`choosing the ${side} purchase count preserves an independent price edit`, async () => {
    await merge(1, [book]);
    const local = { purchased: 1 };
    const other = { ...bought };
    if (side === "server") local.price = 650;
    else other.price = 650;
    await api("items/a", "PATCH", local);
    const conflicts = await blocked(2, [other]);
    const result = await merge(2, [other], { side, conflicts });
    const expected = {
      ...book,
      price: 650,
      purchased: side === "server" ? 2 : 1,
    };
    assert.deepEqual(result.items, [expected]);
    assert.deepEqual(result.upload.items, [expected]);
  });
}

test("a newly conflicting second item invalidates the choice for the first", async () => {
  const second = { ...book, id: "b", name: "Book B" };
  await merge(1, [book, second]);
  for (const id of ["a", "b"])
    await api("items/" + id, "PATCH", { quantity: 1 });
  const first = await blocked(2, [bought, second]);
  assert.deepEqual(
    first.map((row) => row.id),
    ["a"],
  );
  const newer = [bought, { ...second, purchased: 3 }];
  const conflicts = await blocked(3, newer, {
    side: "local",
    conflicts: first,
  });
  assert.deepEqual(
    conflicts.map((row) => row.id),
    ["a", "b"],
  );
  const result = await merge(3, newer, { side: "server", conflicts });
  assert.deepEqual(result.items, newer);
  assert.equal(result.upload, null);
});

test("all small concurrent quantity and purchase edits merge safely in either order", async () => {
  const { mergePurchases } = await import("../src/personalSync.js");
  // Include both inherited (missing) and explicit zero counts.
  const rows = [];
  for (let quantity = 1; quantity <= 4; quantity++) {
    rows.push({ ...book, quantity });
    for (let purchased = 0; purchased <= quantity; purchased++)
      rows.push({ ...book, quantity, purchased });
  }
  const passthrough = (row) => row;
  for (const original of rows)
    for (const local of rows)
      for (const server of rows) {
        const quantity =
          local.quantity === original.quantity
            ? server.quantity
            : local.quantity;
        const purchased =
          local.purchased === original.purchased
            ? server.purchased
            : local.purchased;
        const disputed =
          local.purchased !== original.purchased &&
          server.purchased !== original.purchased &&
          (local.purchased ?? 0) !== (server.purchased ?? 0);
        const state = { booths: [booth], items: [local] };
        const run = () =>
          mergePurchases(
            state,
            { revision: 1, version: historyFor(1)[0], items: [original] },
            {
              revision: 2,
              history: historyFor(2),
              items: [server],
              booths: [booth],
            },
            () => booth.id,
            passthrough,
            passthrough,
          );
        const disputedPlan =
          local.quantity !== original.quantity &&
          server.quantity !== original.quantity &&
          local.quantity !== server.quantity;
        if (disputed || disputedPlan || purchased > quantity) {
          assert.throws(run, { code: "PURCHASE_CONFLICT" });
          assert.equal(state.items[0], local);
        } else {
          const [item] = run().items;
          assert.equal(item.quantity, quantity);
          assert.equal(item.purchased, purchased);
        }
      }
});

for (const deleted of ["local", "server"]) {
  test(`a ${deleted} deletion cannot silently win or lose against a price edit`, async () => {
    await merge(1, [bought]);
    const edited = { ...bought, price: 720 };
    const remote = deleted === "local" ? [edited] : [];
    if (deleted === "local") await api("items/a", "DELETE");
    else await api("items/a", "PATCH", { price: 720 });
    const conflicts = await blocked(2, remote);
    const result = await merge(2, remote, { side: deleted, conflicts });
    assert.deepEqual(result.items, []);
    assert.deepEqual(result.upload?.items ?? [], []);
  });
}

test("two different prices need a choice without losing a new purchase", async () => {
  await merge(1, [book]);
  await api("items/a", "PATCH", { price: 650 });
  const remote = [{ ...bought, price: 700 }];
  const conflicts = await blocked(2, remote);
  const keep = await merge(2, remote, { side: "local", conflicts });
  assert.deepEqual(keep.upload.items, [{ ...bought, price: 650 }]);
});

test("two planned quantities require review and preserve an independent purchase", async () => {
  await merge(1, [book]);
  await api("items/a", "PATCH", { quantity: 4 });
  const remote = [{ ...bought, quantity: 5 }];
  const conflicts = await blocked(2, remote);
  const keep = await merge(2, remote, { side: "local", conflicts });
  assert.deepEqual(keep.upload.items, [{ ...bought, quantity: 4 }]);
});

test("a price edit on another device must not lock in whole-booth progress", async () => {
  await merge(1, [book]);
  await api("booths/b", "PATCH", { progress: "bought" });
  const first = await merge(1, [book]);
  const remote = [{ ...first.items[0], price: 650 }];
  await merge(2, first.items);
  await merge(3, remote);
  await api("booths/b", "PATCH", { progress: "pending" });
  const undo = await merge(3, remote);
  assert.deepEqual(undo.upload?.items, [{ ...book, price: 650 }]);
});
