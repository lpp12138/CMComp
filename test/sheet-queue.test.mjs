import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { sheetQueue } from "../src/sheetQueue.js";
import { storage, newAction } from "../src/teamBoard.js";
import { combined } from "../src/tables.js";

function fixture(id, write) {
  const store = storage(["sheet-queue", id]);
  const login = "amy";
  let rows = [
    {
      login,
      sha: "1",
      table: {
        version: 1,
        items: [],
        booths: [
          {
            name: "Circle",
            day: 1,
            hall: "東",
            space: "A10",
            id: "one",
            progress: "pending",
          },
        ],
      },
    },
  ];
  const client = {
    login,
    versionedWrite: true,
    rows: () => rows,
    async write(table, sha) {
      assert.equal(rows[0].sha, sha);
      await write(table);
      rows = [{ login, sha: String(Number(sha) + 1), table }];
    },
  };
  const initial = {
    repo: id,
    client,
    records: rows,
    kind: "sheets",
    team: combined(id, login, rows),
  };
  let view = initial,
    status;
  const q = sheetQueue({
    initial,
    store,
    active: () => true,
    receive: (v) => (view = v),
    report: (m) => (status = m),
    pending: () => {},
  });
  const edit = (progress) => {
    const b = view.team.booths[0];
    return q.send(
      newAction("booths/" + b.id, "PATCH", {
        progress,
        expectedProgressAt: b.progressAt || "",
      }),
    );
  };
  return {
    q,
    store,
    edit,
    status: () => status,
    booth: () => view.team.booths[0],
  };
}

test(
  "two local sheet changes persist during a slow write and settle in order",
  { timeout: 3000 },
  async () => {
    const gate = Promise.withResolvers();
    const started = Promise.withResolvers();
    const history = [];
    const { q, store, edit, status, booth } = fixture("slow", async (table) => {
      history.push(table.booths[0].progress);
      started.resolve();
      await gate.promise;
    });
    await edit("queued");
    await started.promise;
    await edit("bought");
    assert.equal(booth().progress, "bought");
    assert.equal((await store.list()).length, 2);
    assert.deepEqual(history, ["queued"]);
    const finalTime = booth().progressAt;
    gate.resolve();
    await q.resume();
    assert.deepEqual(history, ["queued", "bought"]);
    assert.equal(booth().progressAt, finalTime);
    assert.equal(status(), "");
    assert.deepEqual(await store.list(), []);
  },
);

test("a transient sheet failure keeps the local preview and pending change until retry", async () => {
  let online = false;
  const { q, store, edit, status, booth } = fixture("retry", async () => {
    if (!online) throw Object.assign(Error("busy"), { status: 503 });
  });
  await edit("queued");
  await q.resume();
  assert.match(status(), /离线/);
  assert.equal(booth().progress, "queued");
  assert.equal((await store.list()).length, 1);
  online = true;
  await q.resume();
  assert.equal(booth().progress, "queued");
  assert.deepEqual(await store.list(), []);
});

test("a rejected progress change rolls back and the next user edit can be saved", async () => {
  let writes = 0;
  const { q, store, edit, status, booth } = fixture("changed", async () => {
    if (!writes++)
      throw Object.assign(Error("changed elsewhere"), { status: 409 });
  });
  await edit("queued");
  await q.resume();
  assert.equal(booth().progress, "pending");
  assert.equal(status(), "changed elsewhere");
  assert.deepEqual(await store.list(), []);
  await edit("bought");
  await q.resume();
  assert.equal(booth().progress, "bought");
  assert.equal(status(), "");
  assert.equal(writes, 2);
});

test(
  "editing while a manual sheet operation runs does not wait for the network",
  { timeout: 3000 },
  async () => {
    const gate = Promise.withResolvers();
    let writes = 0;
    const { q, store, edit, booth } = fixture("manual", async () => {
      writes++;
    });
    const manual = q.exclusive(() => gate.promise);
    await edit("queued");
    assert.equal(booth().progress, "queued");
    assert.equal((await store.list()).length, 1);
    assert.equal(writes, 0);
    gate.resolve();
    await manual;
    await q.resume();
    assert.equal(writes, 1);
    assert.deepEqual(await store.list(), []);
  },
);

test("manual publish drains previous-session edits and receives confirmed revision", async () => {
  const { store, edit, q } = fixture("restore", async () => {
    throw Object.assign(Error("quota"), { status: 403 });
  });
  await edit("queued");
  await q.resume();
  assert.equal((await store.list()).length, 1);
  const resumed = fixture("restore", async () => {});
  await resumed.q.exclusive((latest) => {
    assert.equal(latest.records[0].sha, "2");
    assert.equal(latest.team.booths[0].progress, "queued");
  });
  assert.deepEqual(await store.list(), []);
});
