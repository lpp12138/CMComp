import test from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import * as offline from "../src/offline.js";

async function holdV1(t, name) {
  const req = indexedDB.open(name, 1);
  req.onupgradeneeded = () => req.result.createObjectStore("images");
  const db = await new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  t.after(() => db.close());
  return db;
}

test("blocked image upgrades resume when the last old tab closes", async (t) => {
  globalThis.indexedDB = new IDBFactory();
  const first = await holdV1(t, "one");
  const second = await holdV1(t, "two");
  const states = [];
  const unsubscribe = offline.subscribeImageUpgrade(() =>
    states.push(offline.imageUpgradeBlocked()),
  );
  t.after(unsubscribe);
  const upgrade = offline.imageDatabase(
    "one",
    (db, tx) => {
      tx.objectStore("images").createIndex("size", "size");
    },
    2,
  );
  const opening = upgrade();
  assert.equal(opening, upgrade());
  await t.waitFor(() => assert.equal(offline.imageUpgradeBlocked(), true), {
    timeout: 8000,
  });
  const other = offline.imageDatabase("two", () => {}, 2);
  const another = other();
  await t.waitFor(() => assert.equal(states.length, 2), { timeout: 8000 });
  first.close();
  const db = await opening;
  assert.equal(db.version, 2);
  assert.equal(
    db.transaction("images").objectStore("images").index("size").keyPath,
    "size",
  );
  assert.equal(offline.imageUpgradeBlocked(), true);
  second.close();
  (await another).close();
  db.close();
  assert.deepEqual(states, [true, true, true, false]);
});

test("failed image upgrade clears its notice and permits a retry", async (t) => {
  globalThis.indexedDB = new IDBFactory();
  const older = await holdV1(t, "retry");
  let abort = true;
  const upgrade = offline.imageDatabase(
    "retry",
    (db, tx) => {
      if (abort) tx.abort();
    },
    2,
  );
  const opening = upgrade();
  await t.waitFor(() => assert.equal(offline.imageUpgradeBlocked(), true), {
    timeout: 8000,
  });
  older.close();
  await assert.rejects(opening, { name: "AbortError" });
  assert.equal(offline.imageUpgradeBlocked(), false);
  abort = false;
  const db = await upgrade();
  assert.equal(db.version, 2);
  db.close();
});
