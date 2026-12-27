import "./company-fixture.mjs";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.mjs";
import { personalApi } from "../src/personal.js";
import { api } from "../src/client.js";

const booth = { id: "b", name: "Circle", day: 1 };
const plan = {
  id: "i",
  boothId: "b",
  name: "Book",
  quantity: 3,
  price: 500,
  purchased: 0,
};
const bought = { ...plan, purchased: 2 };
const merge = (remote, choice) =>
  personalApi("sync-purchases", "POST", {
    scope: "owner",
    active: () => true,
    remote,
    choice,
  });
const empty = await personalApi("backup");
test.beforeEach(() => personalApi("restore", "POST", empty));

test("a restored SQLite fork overtaking the cached revision cannot erase purchases", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cmcomp-history-"));
  const db = join(dir, "cmcomp.sqlite"),
    snapshot = join(dir, "old.sqlite");
  let server, root;
  async function close() {
    if (!server) return;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    server = null;
  }
  async function start() {
    server = createApp(dir, { CMCOMP_MODE: "team" }).listen(0, "127.0.0.1");
    await once(server, "listening");
    root = "http://127.0.0.1:" + server.address().port;
  }
  t.after(async () => {
    await close();
    rmSync(dir, { recursive: true, force: true });
  });
  await start();
  const { token } = await api(
    "teams",
    "POST",
    { name: "Test", nickname: "Me", event: "C109" },
    "",
    root,
  );
  const read = () => api("personal", "GET", undefined, token, root);
  const write = (revision, row) =>
    api(
      "personal",
      "POST",
      {
        revision,
        booths: [booth],
        items: [row],
      },
      token,
      root,
    );
  await write(0, plan);
  await close();
  copyFileSync(db, snapshot);
  await start();
  const synced = await write(1, bought);
  await merge(await read());
  await personalApi("items/i", "PATCH", { price: 650 });
  await close();
  copyFileSync(snapshot, db);
  await start();
  await write(1, { ...plan, price: 510 });
  await write(2, { ...plan, price: 520 });
  const fork = await read();
  assert.equal(fork.revision, 3);
  let conflicts;
  await assert.rejects(merge(fork), (err) => {
    conflicts = err.conflicts;
    return err.code === "PURCHASE_CONFLICT";
  });
  assert.equal((await personalApi("team")).items[0].purchased, 2);
  assert.deepEqual(await read(), fork);
  assert.ok(synced.history[0]);
  assert.notEqual(fork.history[1], synced.history[0]);
  const result = await merge(fork, { side: "local", conflicts });
  assert.deepEqual(result.upload.items, [{ ...bought, price: 650 }]);
  const saved = await api("personal", "POST", result.upload, token, root);
  assert.equal(saved.items[0].purchased, 2);
  await personalApi("sync-purchases", "POST", {
    scope: "owner",
    active: () => true,
    parentVersion: result.upload.version,
    ack: {
      revision: saved.revision,
      version: saved.history[0],
      items: result.items,
    },
  });
  await close();
  await start();
  assert.deepEqual((await read()).history, saved.history);
  // A real edit by an old client on the same branch is still an ancestor.
  const legacy = await fetch(root + "/api/personal", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      revision: 4,
      booths: [booth],
      items: [{ ...bought, price: 700 }],
    }),
  });
  assert.equal(legacy.status, 200);
  assert.equal((await legacy.json()).history, undefined);
  const next = await read();
  assert.equal(next.history[1], saved.history[0]);
  assert.equal((await merge(next)).upload, null);
  assert.equal((await personalApi("team")).items[0].price, 700);
  await assert.rejects(
    api("personal", "POST", { ...result.upload, revision: 5 }, token, root),
    { status: 409 },
  );
  assert.deepEqual(await read(), next);
  // Old baselines expire rather than expanding every sync indefinitely.
  for (let i = 5; i < 69; i++) await write(i, plan);
  const expired = await read();
  assert.equal(expired.history.length, 64);
  assert.ok(!expired.history.includes(next.history[0]));
  await assert.rejects(merge(expired), { code: "PURCHASE_CONFLICT" });
  assert.equal((await personalApi("team")).items[0].purchased, 2);
});

for (const [label, initial, incoming] of [
  ["legacy baseline", undefined, ["b3", "b2", "v1"]],
  ["legacy server", ["a2", "v1"], undefined],
  ["two legacy copies", undefined, undefined],
  ["fork sharing an older ancestor", ["a2", "v1"], ["b3", "b2", "v1"]],
  ["wrong ancestor position", ["a2", "v1"], ["b3", "b2", "a2"]],
]) {
  test(
    label + " requires confirmation before reducing a purchase",
    async () => {
      await merge({
        revision: 2,
        history: initial,
        items: [bought],
        booths: [booth],
      });
      for (const items of [[plan], []]) {
        const remote = {
          revision: 3,
          history: incoming,
          items,
          booths: items.length ? [booth] : [],
        };
        await assert.rejects(merge(remote), { code: "PURCHASE_CONFLICT" });
        assert.equal((await personalApi("team")).items[0].purchased, 2);
      }
    },
  );
}

test("an unacknowledged write on a discarded branch cannot be treated as confirmed", async () => {
  const remote = {
    revision: 2,
    history: ["a2", "v1"],
    items: [bought],
    booths: [booth],
  };
  await merge(remote);
  await personalApi("items/i", "PATCH", { purchased: 0 });
  const { upload } = await merge(remote);
  await personalApi("items/i", "PATCH", { purchased: 2 });
  const fork = { ...upload, revision: 3, history: ["b3", "b2", "v1"] };
  let conflicts;
  await assert.rejects(merge(fork), (err) => {
    conflicts = err.conflicts;
    return err.code === "PURCHASE_CONFLICT";
  });
  await assert.rejects(
    merge(
      { ...fork, history: ["c3", "c2", "v1"] },
      { side: "server", conflicts },
    ),
    { code: "PURCHASE_CONFLICT" },
  );
  assert.equal((await personalApi("team")).items[0].purchased, 2);
});
