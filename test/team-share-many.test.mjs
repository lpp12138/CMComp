import test from "node:test";
import assert from "node:assert/strict";
import { updateTeamShares } from "../src/useTeamList.js";

const a = { id: "a", name: "A", day: 1, hall: "东1", space: "A01a" };
const b = { ...a, id: "b", name: "B", space: "A01b" };
const c = { ...a, id: "c", name: "C", space: "A02a" };
const personal = {
  event: "C109",
  booths: [{ ...a, name: "Latest", note: "private", color: 3 }, b],
  items: [
    { id: "book", name: "Book", boothId: "a", price: 500, quantity: 2 },
    { id: "merch", name: "Merch", boothId: "b", price: 1000, quantity: 1 },
  ],
};

test("gallery shares serially add only new sources, with latest products and a single refresh", async () => {
  const writes = [];
  let writing = false,
    refreshes = 0;
  const status = await updateTeamShares([a, b, a, c], personal, {
    active: () => true,
    shared: (row) => row.id === b.id,
    async send(action) {
      assert.equal(writing, false);
      writing = true;
      writes.push(action);
      await Promise.resolve();
      writing = false;
      return { queued: action.data.source === "a" };
    },
    refresh: () => refreshes++,
  });
  assert.equal(status, "离线 · 更改待同步");
  assert.equal(refreshes, 1);
  assert.deepEqual(
    writes.map((row) => row.data.source),
    ["a", "c"],
  );
  for (const { path, method, data } of writes) {
    assert.equal(path, "share");
    assert.equal(method, "POST");
    assert.equal(data.event, personal.event);
    assert.equal(data.booth.note, "");
  }
  assert.equal(writes[0].data.booth.name, "Latest");
  assert.equal(writes[0].data.booth.color, 3);
  assert.deepEqual(writes[0].data.items, [personal.items[0]]);
  assert.equal(writes[1].data.booth.name, c.name);
  assert.deepEqual(writes[1].data.items, []);
});

test("a failed batch refreshes successful shares so retry skips them", async () => {
  const writes = [];
  const shared = new Set();
  const options = {
    active: () => true,
    shared: (row) => shared.has(row.id),
    send({ data }) {
      writes.push(data.source);
      if (writes.length === 2) throw Error("conflict");
    },
    refresh() {
      shared.add("a");
    },
  };
  await assert.rejects(updateTeamShares([a, b], personal, options), /conflict/);
  assert.equal(
    await updateTeamShares([a, b], personal, options),
    "已加入队伍列表",
  );
  assert.deepEqual(writes, ["a", "b", "b"]);
});

test("changing teams during a batch stops subsequent shares and stale refresh", async () => {
  let active = true;
  let writes = 0;
  await assert.rejects(
    updateTeamShares([a, b], personal, {
      active: () => active,
      shared: () => false,
      send() {
        writes++;
        active = false;
      },
      refresh: () => assert.fail("stale refresh"),
    }),
    /请先连接队伍/,
  );
  assert.equal(writes, 1);
});

test("withdraw only my current sources, resolving server aliases once", async () => {
  const writes = [];
  const result = await updateTeamShares([a, b, a, c], personal, {
    remove: true,
    aliases: new Map([["old-a", "a"]]),
    active: () => true,
    shared: (row) => row.id !== b.id,
    send: ({ data }) => writes.push(data),
  });
  assert.equal(result, "已移出队伍列表");
  assert.deepEqual(
    writes,
    ["old-a", "c"].map((source) => ({
      event: personal.event,
      source,
      remove: true,
    })),
  );
});

test("cloud withdrawals use each source's own queued or saved order baseline", async () => {
  const writes = [];
  await updateTeamShares([a, b], personal, {
    remove: true,
    active: () => true,
    shared: () => true,
    cloudStore: {
      list: async () => [
        { path: "share", data: { source: "a", items: [{ id: "pending" }] } },
      ],
      read: async (key) => {
        assert.equal(key, "follow:b");
        return JSON.stringify({ items: [{ id: "saved" }] });
      },
    },
    send: ({ data }) => writes.push(data),
  });
  assert.deepEqual(
    writes.map((d) => [d.source, d.remove, d.previous[0].id]),
    [
      ["a", true, "pending"],
      ["b", true, "saved"],
    ],
  );
});
