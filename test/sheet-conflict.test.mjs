import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { sheetQueue } from "../src/sheetQueue.js";
import { shareAction } from "../src/teamCloud.js";
import { storage, newAction } from "../src/teamBoard.js";
import { combined } from "../src/tables.js";

test("rejected offline booth and dependent order survive restart without replay", async () => {
  const scope = ["sheet-queue", "offline-booth-conflict"];
  const login = "amy";
  const records = [
    { login, sha: "1", table: { version: 1, booths: [], items: [] } },
  ];
  let online = false;
  let writes = 0;
  const client = {
    login,
    versionedWrite: true,
    rows: () => records,
    async write() {
      writes++;
      if (!online) throw Object.assign(Error("offline"), { status: 503 });
      throw Object.assign(Error("changed elsewhere"), { status: 409 });
    },
  };
  let conflicts, view;
  const open = () =>
    sheetQueue({
      initial: {
        repo: "test",
        kind: "sheets",
        client,
        records,
        team: combined("test", login, records),
      },
      store: storage(scope),
      active: () => true,
      receive: (next) => (view = next),
      conflicts: (rows) => (conflicts = rows),
      report() {},
      pending() {},
    });
  const offline = open();
  const booth = newAction("booths", "POST", {
    name: "Circle",
    day: 1,
    hall: "東",
    space: "A10",
    note: "Keep this note",
  });
  const created = await offline.send(booth);
  await offline.resume();
  const item = newAction("items", "POST", {
    boothId: created.id,
    name: "Book",
    price: 500,
    quantity: 1,
  });
  await offline.send(item);
  await offline.resume();
  assert.deepEqual(await storage(scope).list(), [booth, item]);
  online = true;
  const before = writes;
  await open().resume();
  assert.equal(writes, before + 1);
  assert.deepEqual(view.team.booths, []);
  assert.deepEqual(await storage(scope).list(), []);
  conflicts = null;
  const reopened = open();
  await reopened.resume();
  assert.deepEqual(conflicts, [
    { ...booth, conflict: "changed elsewhere" },
    { ...item, conflict: "未找到摊位" },
  ]);
  await reopened.dismiss(booth.id);
  assert.deepEqual(
    conflicts.map((row) => row.id),
    [item.id],
  );
  await reopened.resume();
  assert.equal(writes, before + 1);
});

test("a rejected follow cannot republish private purchases after dismissal", async () => {
  const store = storage(["sheet-queue", "follow-conflict"]);
  const login = "amy";
  const booth = { id: "one", day: 1, hall: "東", space: "A10", name: "Circle" };
  const personal = {
    event: "C109",
    booths: [booth],
    items: [
      {
        id: "i",
        boothId: "one",
        name: "Book",
        quantity: 3,
        price: 500,
        purchased: 0,
      },
    ],
  };
  const base = shareAction(booth, personal);
  const key = "follow:one";
  await store.put(key, JSON.stringify(base));
  let rows = [
    {
      login,
      sha: "1",
      table: { version: 1, booths: [base.booth], items: base.items },
    },
  ];
  const writes = [];
  const client = {
    login,
    versionedWrite: true,
    rows: () => rows,
    async write(table, sha) {
      writes.push([sha, table.items[0].purchased]);
      if (writes.length === 1) {
        const items = [{ ...table.items[0], purchased: 2 }];
        rows = [{ login, sha: "2", table: { ...table, items } }];
        throw Object.assign(Error("changed elsewhere"), { status: 409 });
      }
      rows = [{ login, sha: String(Number(sha) + 1), table }];
    },
  };
  const open = () =>
    sheetQueue({
      initial: {
        repo: "test",
        kind: "sheets",
        client,
        records: rows,
        team: combined("test", login, rows),
      },
      store,
      active: () => true,
      receive() {},
      report() {},
      pending() {},
    });
  let queue = open();
  async function follow(saved) {
    saved ??= await store.read(key);
    const payload = shareAction(booth, personal);
    if (JSON.stringify(payload) === saved) return;
    const action = newAction("share", "POST", {
      ...payload,
      previous: JSON.parse(saved).items,
    });
    await queue.send(action, saved);
    await queue.resume();
  }
  personal.items[0].purchased = 1;
  await follow();
  const [conflict] = await store.list(true);
  assert.equal(conflict.data.items[0].purchased, 1);
  queue = open();
  await queue.resume();
  const savedBeforeToggle = await store.read(key);
  for (const remove of [true, false]) {
    await assert.rejects(
      queue.send(
        newAction("share", "POST", shareAction(booth, personal, remove)),
      ),
      /changed elsewhere/,
    );
  }
  assert.equal(await store.read(key), savedBeforeToggle);
  assert.deepEqual(await store.list(), []);
  assert.deepEqual(await store.list(true), [conflict]);
  personal.items[0].price = 700;
  await follow();
  assert.deepEqual(writes, [["1", 1]]);
  await queue.dismiss(conflict.id);
  await follow(JSON.stringify(base));
  assert.deepEqual(writes, [["1", 1]]);
  await follow();
  assert.equal(rows[0].table.items[0].price, 700);
  assert.equal(rows[0].table.items[0].purchased, 2);
  personal.items[0].purchased = 3;
  await follow();
  assert.deepEqual(writes, [
    ["1", 1],
    ["2", 2],
    ["3", 3],
  ]);
  assert.deepEqual(await store.list(true), []);
});

test("a stored share conflict blocks only that source until dismissal", async () => {
  const store = storage(["sheet-queue", "manual-share-conflict"]);
  const login = "amy";
  let records = [
    { login, sha: "1", table: { version: 1, booths: [], items: [] } },
  ];
  const client = {
    login,
    versionedWrite: true,
    rows: () => records,
    async write(table, sha) {
      records = [{ login, sha: String(Number(sha) + 1), table }];
    },
  };
  const queue = sheetQueue({
    initial: {
      repo: "test",
      kind: "sheets",
      client,
      records,
      team: combined("test", login, records),
    },
    store,
    active: () => true,
    receive() {},
    report() {},
    pending() {},
  });
  const share = (id, space) => {
    const booth = { id, day: 1, hall: "東", space, name: id };
    return newAction(
      "share",
      "POST",
      shareAction(booth, {
        event: "C109",
        booths: [booth],
        items: [],
      }),
    );
  };
  const rejected = share("one", "A10");
  await store.put("op:" + rejected.id, { ...rejected, conflict: "changed" });
  await assert.rejects(queue.send(share("one", "A10")), /changed/);
  await queue.send(share("two", "A11"));
  await queue.resume();
  assert.deepEqual(
    records[0].table.booths.map((b) => b.id),
    ["two"],
  );
  await queue.dismiss(rejected.id);
  await queue.send(share("one", "A10"));
  await queue.resume();
  assert.deepEqual(
    records[0].table.booths.map((b) => b.id),
    ["two", "one"],
  );
  assert.deepEqual(await store.list(true), []);
});
