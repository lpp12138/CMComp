import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { inLibrary } from "../src/library.js";
import {
  storage,
  enqueue,
  createServerBoard,
  newAction,
} from "../src/teamBoard.js";
import { shareAction, writeCloud } from "../src/teamCloud.js";
import { combined } from "../src/tables.js";

test("offline progress and orders survive reload, settle once and report conflicts", async () => {
  const scope = ["one", "two"];
  const saved = storage(scope);
  const snapshot = {
    booths: [{ id: "b", name: "Test", progress: "pending", progressAt: "" }],
    items: [],
    me: { id: "me", name: "甲" },
  };
  const calls = [],
    messages = [];
  let online = true;
  async function request(path, method, data) {
    if (!online) throw new TypeError("Failed to fetch");
    if (method === "GET") return snapshot;
    calls.push(data.operationId);
    if (path === "items/batch") snapshot.items.push(...data.rows);
    if (path === "booths/b")
      throw Object.assign(Error("conflict"), { status: 409 });
    return { ok: true };
  }
  const first = createServerBoard({ store: saved, request });
  await first.get();
  online = false;
  await first.send(
    newAction("booths/b", "PATCH", {
      progress: "queued",
      expectedProgressAt: "",
    }),
  );
  const rows = [{ name: "book", quantity: 1, price: 500 }];
  await first.send(newAction("items/batch", "POST", { boothId: "b", rows }));
  const board = createServerBoard({
    store: storage(scope),
    request,
    report: (m) => messages.push(m),
  });
  const offline = await board.get();
  assert.equal(offline.booths[0].progress, "queued");
  assert.equal(offline.items.length, 1);
  assert.equal((await storage(["one", "someone else"]).list()).length, 0);
  online = true;
  assert.equal((await board.get()).booths[0].progress, "pending");
  assert.equal((await board.get()).items.length, 1);
  assert.equal(calls.length, 2);
  assert.equal((await saved.list()).length, 0);
  assert.ok(messages.includes("conflict"));
});

test("shared table combines demand and accepts progress edits from a member without personal demand", async () => {
  const booth = {
    name: "A",
    day: 1,
    hall: "东1",
    space: "あ-01a",
    id: "a",
    note: "private",
    imageUrl: "blob:photo",
    thumbnailUrl: "https://example.com/cut.png",
    secondThumbnailUrl: "blob:cut",
  };
  const personal = {
    event: "C109",
    booths: [booth],
    items: [
      { name: "新刊", price: 800, quantity: 2, id: "book", boothId: "a" },
    ],
  };
  const share = shareAction(booth, personal);
  assert.ok(!JSON.stringify(share).includes("private"));
  assert.ok(!JSON.stringify(share).includes("blob:photo"));
  assert.equal(share.booth.thumbnailUrl, booth.thumbnailUrl);
  assert.ok(!share.booth.secondThumbnailUrl);
  let rows = [
    {
      login: "alice",
      sha: "1",
      table: { version: 1, booths: [share.booth], items: share.items },
    },
  ];
  const client = {
    login: "bob",
    read: async () => rows,
    rows: () => rows,
    write: async (table, sha) => {
      assert.equal(sha, rows[1]?.sha || null);
      rows = [rows[0], { login: "bob", sha: String(Number(sha) + 1), table }];
    },
  };
  const connection = {
    repo: "friends",
    records: rows,
    team: combined("friends", "bob", rows),
    client,
  };
  const boothId = connection.team.booths[0].id;
  const result = await writeCloud(
    connection,
    newAction("booths/" + boothId, "PATCH", { progress: "queued" }),
  );
  assert.equal(result.updated.team.booths[0].progressBy, "bob");
  assert.equal(result.updated.team.booths[0].progress, "queued");
  assert.equal(result.updated.team.booths.length, 1);
  assert.equal(rows[1].table.booths.length, 0);
  const purchase = await writeCloud(
    result.updated,
    newAction("items/batch", "POST", {
      boothId,
      rows: [{ name: "新刊", price: 800, quantity: 1 }],
    }),
  );
  assert.equal(purchase.updated.team.booths.length, 1);
  assert.deepEqual(purchase.updated.team.booths[0].owners, ["alice", "bob"]);
  assert.equal(purchase.updated.team.items.length, 2);
  assert.equal(purchase.updated.team.booths[0].progress, "queued");
  const mine = purchase.updated.team.items[1];
  await assert.rejects(
    writeCloud(purchase.updated, newAction("items/alice:book", "DELETE")),
    /自己的分页/,
  );
  const edit = await writeCloud(
    purchase.updated,
    newAction("items/" + mine.id, "PATCH", { quantity: 2 }),
  );
  assert.equal(edit.updated.team.items[1].quantity, 2);
  const removed = await writeCloud(
    edit.updated,
    newAction("items/" + mine.id, "DELETE"),
  );
  assert.equal(removed.updated.team.items.length, 1);
  assert.equal(removed.updated.team.items[0].requesterId, "alice");
});

test("同一摊位离线更新云表格只提交最终进度，保留第一次基线", async () => {
  const store = storage(["cloud", "test"]);
  const path = "booths/abc";
  const first = newAction(path, "PATCH", {
    progress: "queued",
    expectedProgressAt: "initial",
  });
  await enqueue(store, first);
  const second = newAction(path, "PATCH", {
    progress: "other",
    progressNote: "等待补货",
    expectedProgressAt: "preview",
  });
  await enqueue(store, second);
  const rows = await store.list();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, first.id);
  assert.deepEqual(rows[0].data, {
    ...second.data,
    expectedProgressAt: "initial",
  });
  assert.equal(second.data.expectedProgressAt, "preview");
});

test("品书库及批量发布排除纯浏览缓存，保留个人明确选择和编辑", () => {
  const row = {
    catalog: true,
    imageUrl: "https://example.com/book",
    menuUrl: "https://example.com/post",
  };
  assert.equal(inLibrary(row), false);
  assert.equal(
    inLibrary({ official: true, note: "备注", circleNote: "备注" }),
    false,
  );
  assert.equal(
    inLibrary({ official: true, note: "采购", circleNote: "备注" }),
    true,
  );
  assert.equal(inLibrary(row, true), true);
  assert.equal(inLibrary({ ...row, personalEntry: true }), true);
  assert.equal(inLibrary({ ...row, marked: true }), true);
  assert.equal(inLibrary({ name: "手动添加" }), true);
});

test("batch follow lookup isolates member and event and excludes queued writes", async () => {
  const current = storage(["sheets:sample", "me", "C109"]);
  await current.put("follow:one", "a");
  await current.put("follow:two", "b");
  await current.put("op:one", "unrelated");
  await storage(["sheets:sample", "me", "C110"]).put("follow:one", "other");
  await storage(["sheets:sample", "you", "C109"]).put("follow:three", "other");
  assert.deepEqual(
    await current.follows(),
    new Map([
      ["one", "a"],
      ["two", "b"],
    ]),
  );
});

for (const kind of ["github", "sheets"]) {
  test(
    kind +
      " preserves independent team orders and progress when a share changes or is withdrawn",
    async () => {
      const booth = {
        id: "local",
        name: "A",
        day: 1,
        hall: "东1",
        space: "A01a",
      };
      const personal = {
        event: "C109",
        items: [
          {
            id: "personal-item",
            boothId: booth.id,
            name: "personal",
            price: 500,
            quantity: 1,
          },
        ],
      };
      let rows = [
        {
          login: "alice",
          sha: "1",
          table: { version: 1, booths: [], items: [] },
        },
      ];
      const client = {
        login: "alice",
        read: async () => rows,
        rows: () => rows,
        write: async (table, sha) => {
          assert.equal(sha, rows[0].sha);
          rows = [{ login: "alice", sha: String(+sha + 1), table }];
        },
      };
      let c = {
        kind,
        repo: "team",
        client,
        records: rows,
        team: combined("team", "alice", rows),
      };
      async function write(path, method, data) {
        const action = newAction(path, method, data);
        action.time = Date.parse("2026-12-15T06:00:00Z");
        c = (await writeCloud(c, action)).updated;
      }
      await write("share", "POST", shareAction(booth, personal));
      const id = c.team.booths[0].id;
      personal.items[0].quantity = 5;
      const previous = shareAction(booth, personal);
      await write("share", "POST", previous);
      await write("items/" + c.team.items[0].id, "PATCH", { purchased: 4 });
      personal.items[0].quantity = 2;
      await write("share", "POST", {
        ...shareAction(booth, personal),
        previous: previous.items,
      });
      assert.equal(c.team.items[0].quantity, 4);
      assert.equal(c.team.items[0].purchased, 4);
      await write("items/batch", "POST", {
        boothId: id,
        rows: [{ name: "direct", price: 300, quantity: 2 }],
      });
      await write("booths/" + id, "PATCH", { progress: "bought" });
      const changed = {
        ...booth,
        progress: "queued",
        progressAt: "2026-12-15T06:12:00.000Z",
      };
      await write("share", "POST", shareAction(changed, personal));
      assert.equal(c.team.booths[0].progress, "bought");
      assert.equal(c.team.booths[0].progressBy, "alice");
      assert.equal(c.team.booths[0].progressAt, "2026-12-15T06:00:00.000Z");
      assert.equal(c.team.items.length, 2);
      await write("share", "POST", shareAction(changed, personal, true));
      assert.equal(
        c.team.shares.some((s) => s.source === booth.id),
        false,
      );
      assert.deepEqual(
        c.team.items.map((i) => [i.boothId, i.name, i.quantity]),
        [[id, "direct", 2]],
      );
      assert.equal(c.team.booths[0].progress, "bought");
      assert.equal(c.team.booths[0].progressBy, "alice");
      await write("share", "POST", shareAction(changed, personal));
      assert.equal(rows[0].table.booths.length, 1);
      assert.equal(c.team.items.length, 2);
      assert.equal(c.team.booths[0].progress, "bought");
      assert.ok(rows[0].table.items.every((i) => i.boothId === booth.id));
      await write(
        "share",
        "POST",
        shareAction({ ...changed, space: "A02a" }, personal),
      );
      assert.equal(c.team.booths.length, 2);
      assert.equal(c.team.items.find((i) => i.name === "direct").boothId, id);
      assert.notEqual(
        c.team.items.find((i) => i.name === "personal").boothId,
        id,
      );
    },
  );
}

test("HTML gateway failures and credentials retain operations until acknowledged", async (t) => {
  const { api, parseRows } = await import("../src/client.js");
  assert.throws(() => parseRows("a,3,h,s", false, "C110"));
  assert.equal(parseRows("a, 2 ,h,s", false, "C110")[0].day, 2);
  let status = 502;
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(status ? "<html>" : "{}", { status: status || 200 }),
  );
  const store = storage(["team-board-replay"]);
  const board = createServerBoard({
    store,
    request: (path, method, data) => api(path, method, data, "token", ""),
  });
  const action = newAction("share", "POST", {
    source: "b",
    booth: { id: "b" },
    items: [],
  });
  assert.equal((await board.send(action)).queued, true);
  for (status of [401, 403, 429, 502]) {
    await assert.rejects(api("team", "GET", undefined, "token", ""), {
      status,
    });
    await board.get().catch(() => {});
    assert.equal((await store.list()).length, 1);
    assert.equal(await store.read("follow:b"), undefined);
  }
  status = 0;
  await board.get();
  assert.equal((await store.list()).length, 0);
  assert.deepEqual(JSON.parse(await store.read("follow:b")), action.data);
});

test("a bad encrypted operation pauses its outbox and preserves all entries", async () => {
  const store = storage(["outbox"], {
    decryptQueue: (value) => {
      if (value === "bad") throw Error("old key");
      return value;
    },
  });
  await store.put("op:bad", "bad");
  await store.put("op:good", { id: "good", time: 1 });
  await assert.rejects(store.list(), { code: "QUEUE_DECRYPTION", count: 1 });
  assert.equal((await store.read("op:good")).id, "good");
  assert.equal(await storage(["outbox"]).read("op:bad"), "bad");
});

test(
  "team stream recognizes CRLF frames with event and id fields",
  { timeout: 2000 },
  async (t) => {
    const { watchTeam } = await import("../src/teamBoard.js");
    t.mock.method(
      globalThis,
      "fetch",
      async () => new Response("id: 4\r\nevent: update\r\ndata: ok\r\n\r\n"),
    );
    const { promise, resolve } = Promise.withResolvers();
    const stop = watchTeam("", "token", resolve);
    try {
      await promise;
    } finally {
      stop();
    }
  },
);

test("logout clears the snapshot without deleting queued orders, then clears the settled scope", async () => {
  const store = storage(["logout", "C109"]);
  await store.put("snapshot", { booths: [] });
  await store.put("follow:b", "baseline");
  const action = await enqueue(
    store,
    newAction("booths/batch", "POST", { rows: [{ name: "A" }] }),
  );
  assert.equal(await store.forgetSnapshot(), 1);
  assert.equal(await store.read("snapshot"), undefined);
  assert.deepEqual(await store.list(), [action]);
  await store.remove("op:" + action.id);
  assert.equal(await store.forgetSnapshot(), 0);
  assert.equal(await store.read("follow:b"), undefined);
});
