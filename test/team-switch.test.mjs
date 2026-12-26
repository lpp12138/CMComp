import test from "node:test";
import assert from "node:assert/strict";
Object.defineProperty(globalThis, "localStorage", {
  value: {},
  configurable: true,
});
const { createCloudSync } = await import("../src/useTeamList.js");
const { newAction } = await import("../src/teamBoard.js");

function fixture(refresh = false) {
  const read = Promise.withResolvers();
  const started = Promise.withResolvers();
  const pending = new Map();
  const store = {
    put: (key, value) => pending.set(key, value),
    list: () => [...pending.values()],
    remove: (key) => pending.delete(key),
  };
  const active = { current: { store } };
  const connection = {
    current: {
      client: {
        login: "Alice",
        read() {
          started.resolve();
          return read.promise;
        },
        rows: () => [],
      },
      records: [],
    },
  };
  const updates = [],
    messages = [];
  const sync = createCloudSync({
    store,
    active,
    connection,
    received: (next) => updates.push(next),
    report: (value) => messages.push(value),
  });
  function switchTeam(reuseStore = false) {
    active.current = { store: reuseStore ? store : {} };
    connection.current = { client: { login: "Bob" }, records: [] };
  }
  const action = newAction("share", "POST", {
    source: "a",
    remove: true,
    previous: [],
  });
  const result = sync(refresh ? undefined : action);
  return {
    started: started.promise,
    result,
    read,
    store,
    switchTeam,
    updates,
    messages,
  };
}

for (const outcome of ["offline", "409", "409 during removal", "409 after reconnect"]) {
  test("Git team switch ignores a late failure: " + outcome, async () => {
    const f = fixture();
    await f.started;
    if (outcome === "409 during removal") {
      const remove = f.store.remove;
      f.store.remove = async (key) => {
        remove(key);
        f.switchTeam();
      };
    } else f.switchTeam(outcome === "409 after reconnect");
    const offline = outcome === "offline";
    f.read.reject(
      offline
        ? new TypeError("Failed to fetch")
        : Object.assign(Error("conflict"), { status: 409 }),
    );
    await f.result;
    assert.deepEqual(f.updates, []);
    assert.deepEqual(f.messages, []);
    assert.equal(f.store.list().length, offline ? 1 : 0);
  });
}

test("Git reconnect drops an old refresh error even when the store is reused", async () => {
  const f = fixture(true);
  await f.started;
  f.switchTeam(true);
  f.read.reject(Object.assign(Error("expired"), { status: 401 }));
  await f.result;
  assert.deepEqual(f.updates, []);
  assert.deepEqual(f.messages, []);
});

test("Git refresh surfaces an error on the active client", async () => {
  const f = fixture(true);
  await f.started;
  f.read.reject(Error("expired"));
  await assert.rejects(f.result, /expired/);
});

test("Git conflict still refreshes and reports on the original team", async () => {
  const f = fixture();
  await f.started;
  f.read.reject(Object.assign(Error("conflict"), { status: 409 }));
  await assert.rejects(f.result, /conflict/);
  assert.equal(f.updates.length, 1);
  assert.deepEqual(f.messages, ["conflict"]);
  assert.equal(f.store.list().length, 0);
});

test("Git team switch ignores a late refresh without clearing the new team's status", async () => {
  const f = fixture(true);
  await f.started;
  f.switchTeam();
  f.read.resolve([]);
  await f.result;
  assert.deepEqual(f.updates, []);
  assert.deepEqual(f.messages, []);
});

test("Git offline edits still project on the original team", async () => {
  const f = fixture();
  await f.started;
  f.read.reject(new TypeError("Failed to fetch"));
  assert.equal((await f.result).queued, true);
  assert.equal(f.updates[0].client.login, "Alice");
  assert.equal(f.store.list().length, 1);
});
