import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { storage, createServerBoard } from "../src/teamBoard.js";

test("encrypted queue reads one consistent snapshot regardless of size", async (t) => {
  let decoded = 0;
  const store = storage(["111", "one"], {
    encryptQueue: JSON.stringify,
    decryptQueue: async (value) => {
      decoded++;
      return JSON.parse(value);
    },
  });
  for (let i = 0; i < 35; i++) {
    await store.put("op:" + i, { id: String(i), time: i, conflict: i === 5 });
  }
  await storage(["111", "two"]).put("op:other", { id: "other" });
  const transactions = t.mock.method(IDBDatabase.prototype, "transaction");
  assert.equal((await store.list()).length, 34);
  assert.equal(transactions.mock.callCount(), 1);
  assert.equal(decoded, 35);
  decoded = 0;
  transactions.mock.resetCalls();
  const { pending, conflicts } = await store.queues();
  assert.equal(transactions.mock.callCount(), 1);
  assert.equal(decoded, 35);
  assert.deepEqual(conflicts.map((row) => row.id), ["5"]);
  assert.equal(pending.length, 34);
});

test("server refresh reuses pending snapshot and reads again after replay", async (t) => {
  const store = storage(["111", "refresh"]);
  await store.put("op:a", { id: "a", time: 1, path: "items/a", method: "DELETE" });
  await store.put("op:b", { id: "b", time: 2, conflict: "changed" });
  const reads = t.mock.method(IDBObjectStore.prototype, "getAll");
  const calls = [];
  const board = createServerBoard({
    store,
    request: async (path) => {
      calls.push(path);
      return { items: [], booths: [] };
    },
    conflicts: (rows) => assert.deepEqual(rows.map((row) => row.id), ["b"]),
  });
  await board.get();
  assert.deepEqual(calls, ["items/a", "team"]);
  assert.equal(reads.mock.callCount(), 2);
});

test("concurrent writers and rewrites keep insertion order across clock rollback", async () => {
  const scope = ["111", "order"];
  await Promise.all(["z", "y", "x"].map((id, i) =>
    storage(scope).put("op:" + id, { id, time: 100 - i }),
  ));
  await storage(scope).put("op:z", { id: "z", time: 200 });
  assert.deepEqual((await storage(scope).list()).map((row) => row.id), ["z", "y", "x"]);
});

test("legacy edits retain timestamp order ahead of newer edits even after rewriting", async () => {
  const scope = ["111", "legacy"];
  const store = storage(scope);
  await store.read("snapshot");
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open("cmcomp-team-board");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    await new Promise((resolve, reject) => {
      const tx = database.transaction("entries", "readwrite");
      const entries = tx.objectStore("entries");
      for (const [id, time] of [["z", 100], ["a", 101]])
        entries.put({ id, time }, JSON.stringify(scope) + ":op:" + id);
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    database.close();
  }
  await store.put("op:b", { id: "b", time: 0 });
  await store.put("op:z", { id: "z", time: 100, changed: true });
  assert.deepEqual((await store.list()).map((row) => row.id), ["z", "a", "b"]);
});
