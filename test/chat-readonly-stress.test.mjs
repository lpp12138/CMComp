import assert from "node:assert/strict";
import { test } from "node:test";
import { chatTools, runAgentTurn } from "../src/agentChat.js";
import { dispatchTool } from "../src/agent.js";

const mark = { id: "a", marked: true };
const batch = { ids: ["a", "b"], marked: true };

function fixture(t) {
  const changes = [],
    requests = [],
    prompts = [],
    scans = [];
  const ctx = {
    isLocal: false,
    viewGit: false,
    writable: false,
    capabilities: { catalog: true, scan: true },
    t: {
      id: "team1",
      name: "Fixture",
      me: { id: "member1" },
      event: "C109",
      items: [],
      booths: ["a", "b"].map((id, i) => ({
        id,
        webId: String(i + 11),
        name: "同名社团",
        day: i + 1,
        space: "A01a",
        marked: false,
      })),
    },
    async load() {},
    async api(path, method, body) {
      if (path === "team") return ctx.t;
      changes.push([path, method, body]);
      return body;
    },
    async scan(rows) {
      scans.push(rows);
      return [];
    },
  };
  t.mock.method(globalThis, "fetch", async (path, { body }) => {
    const input = JSON.parse(body);
    requests.push([path, input]);
    return Response.json({
      webId: input.webId,
      marked: true,
      color: 1,
      circleNote: "",
      rows: [{ webId: "88", name: "Synthetic", day: 1, space: "A08a" }],
    });
  });
  async function run(name, args, { before, approve = () => true } = {}) {
    let round = 0;
    return runAgentTurn({
      question: "请操作已选摊位",
      getContext: () => ctx,
      signal: new AbortController().signal,
      approve(review) {
        prompts.push(review);
        return approve(review);
      },
      complete: async () => {
        if (round++) return { content: "OK" };
        before?.();
        return {
          tool_calls: [
            {
              id: "test",
              type: "function",
              function: { name, arguments: JSON.stringify(args) },
            },
          ],
        };
      },
    });
  }
  return { ctx, changes, requests, prompts, scans, run };
}

test("merged Git / spreadsheet views reject every forged write path, even with MCP writes enabled", async (t) => {
  const { ctx, changes, requests, prompts, scans, run } = fixture(t);
  Object.assign(ctx, { viewGit: true, writable: true });
  const offered = new Map(
    chatTools(ctx).map((v) => [
      v.function.name,
      v.function.parameters.properties,
    ]),
  );
  assert.ok(offered.has("get_circle"));
  assert.ok(!("apply" in offered.get("scan_menus")));
  for (const [name, args] of Object.entries({
    set_mark: mark,
    set_favorites: batch,
    edit_favorite: { id: "a", color: 18 },
    set_progress: { id: "a", progress: "queued" },
    add_items: {
      boothId: "a",
      rows: [{ name: "book", price: 100, quantity: 1 }],
    },
    update_menu: { id: "a", menuUrl: "https://example.org/post" },
    web_catalog: { query: "sample", apply: true },
    scan_menus: { ids: ["a"], apply: true },
    find_group_menus: { allMarked: true, apply: true },
  })) {
    if (name !== "scan_menus") assert.ok(!offered.has(name), name);
    await run(name, args);
  }
  assert.deepEqual([changes, requests, prompts, scans], [[], [], [], []]);
  await run("scan_menus", { ids: ["a"] });
  assert.equal(scans.length, 1);
  assert.deepEqual([changes, requests, prompts], [[], [], []]);
});

test("team batch edits are local, reject color, and grant no MCP rights", async (t) => {
  const { ctx, changes, requests, prompts, run } = fixture(t);
  await assert.rejects(dispatchTool("set_mark", mark, ctx), /只读/);
  await run("set_favorites", { ...batch, color: 1 });
  await run("edit_favorite", { id: "a", color: 18 });
  assert.deepEqual([changes, prompts], [[], []]);
  await run("set_favorites", batch);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].official, false);
  assert.deepEqual(
    prompts[0].favorites.map((b) => b.day),
    [1, 2],
  );
  assert.deepEqual(
    changes,
    batch.ids.map((id) => ["booths/" + id, "PATCH", { marked: true }]),
  );
  assert.deepEqual(requests, []);
  assert.equal(ctx.writable, false);
  await assert.rejects(dispatchTool("set_mark", mark, ctx), /只读/);
  assert.equal(changes.length, 2);
});

test("MCP permission does not bypass in-app single or batch refusal", async (t) => {
  const { ctx, changes, requests, prompts, run } = fixture(t);
  ctx.writable = true;
  await run("set_mark", mark, { approve: () => false });
  await run("set_favorites", batch, { approve: () => false });
  assert.equal(prompts.length, 2);
  assert.deepEqual([changes, requests], [[], []]);
  await dispatchTool("set_mark", mark, ctx);
  assert.deepEqual(changes, [["booths/a", "PATCH", { marked: true }]]);
});

for (const [label, change] of Object.entries({
  member: (ctx) => {
    ctx.t.me.id = "member2";
  },
  workspace: (ctx) => {
    ctx.t.id = "team2";
  },
  event: (ctx) => {
    ctx.t.event = "C110";
  },
  merged: (ctx) => {
    ctx.viewGit = true;
  },
  personal: (ctx) => {
    ctx.isLocal = true;
  },
})) {
  for (const phase of ["approval", "next target"]) {
    test(
      "switching " +
        label +
        " during " +
        phase +
        " stops the approved team batch",
      async (t) => {
        const { ctx, changes, requests, prompts, run } = fixture(t);
        if (phase === "next target") ctx.load = async () => change(ctx);
        await assert.rejects(
          run("set_favorites", batch, {
            approve: () => {
              if (phase === "approval") change(ctx);
              return true;
            },
          }),
          /已切换/,
        );
        assert.equal(prompts.length, 1);
        assert.deepEqual(requests, []);
        assert.deepEqual(
          changes,
          phase === "approval" ? [] : [["booths/a", "PATCH", { marked: true }]],
        );
      },
    );
  }
}

test("disconnect after the first official confirmation leaves the next target untouched", async (t) => {
  const { ctx, changes, requests, run } = fixture(t);
  ctx.isLocal = true;
  ctx.load = async () => {
    ctx.capabilities.catalog = false;
  };
  const result = await run("set_favorites", batch);
  assert.match(result, /1 \/ 2/);
  assert.deepEqual(
    changes.map(([path]) => path),
    ["confirmed/a"],
  );
  assert.deepEqual(
    requests.map(([, body]) => body.webId),
    ["11"],
  );
});

test("catalog import cannot use a capability revoked during model inference", async (t) => {
  const { ctx, changes, requests, prompts, run } = fixture(t);
  ctx.isLocal = true;
  await run(
    "web_catalog",
    { apply: true, query: "demo" },
    {
      before: () => {
        ctx.capabilities.catalog = false;
      },
    },
  );
  assert.deepEqual([changes, requests, prompts], [[], [], []]);
});

test("a pending menu lookup cannot use a scan capability revoked during inference", async (t) => {
  const { ctx, scans, changes, run } = fixture(t);
  await run(
    "scan_menus",
    { ids: ["a"] },
    {
      before: () => {
        ctx.capabilities.scan = false;
      },
    },
  );
  assert.deepEqual([scans, changes], [[], []]);
});

test("revoking the catalog grant inside an open approval must block imports", async (t) => {
  const { ctx, changes, requests, prompts, run } = fixture(t);
  ctx.isLocal = true;
  await run(
    "web_catalog",
    { apply: true, query: "demo" },
    {
      approve: () => {
        ctx.capabilities.catalog = false;
        return true;
      },
    },
  );
  assert.equal(prompts.length, 1);
  assert.deepEqual([requests, changes], [[], []]);
});

test("a workspace switch during an approved directory fetch blocks its delayed import", async (t) => {
  const { ctx, changes, prompts, run } = fixture(t);
  ctx.isLocal = true;
  globalThis.fetch.mock.mockImplementationOnce(async () => {
    ctx.t.event = "C110";
    return Response.json({
      rows: [{ webId: "88", name: "Fixture", day: 1, space: "A08a" }],
    });
  });
  await assert.rejects(
    run("web_catalog", { query: "demo", apply: true }),
    /已切换/,
  );
  assert.equal(prompts.length, 1);
  assert.deepEqual(changes, []);
});

test("switch to merged view while reading a roster must block a delayed menu patch", async (t) => {
  const { ctx, changes, prompts, run } = fixture(t);
  const base = ctx.api;
  ctx.api = async (...args) => {
    if (args[0] === "team") ctx.viewGit = true;
    return base(...args);
  };
  await assert.rejects(
    run("update_menu", { id: "a", menuUrl: "https://example.org/post" }),
    /已切换/,
  );
  assert.equal(prompts.length, 1);
  assert.deepEqual(changes, []);
});

test("a tool unavailable at dispatch cannot be introduced by enabling its connector mid-turn", async (t) => {
  const { ctx, changes, requests, prompts, run } = fixture(t);
  ctx.isLocal = true;
  ctx.capabilities.catalog = false;
  await run(
    "edit_favorite",
    { id: "b", color: 1 },
    {
      before: () => {
        ctx.capabilities.catalog = true;
      },
    },
  );
  assert.deepEqual([changes, requests, prompts], [[], [], []]);
});

test("revoking unrelated catalog access leaves previously approved team marks independent", async (t) => {
  const { ctx, changes, requests, prompts, run } = fixture(t);
  ctx.load = async () => {
    ctx.capabilities.catalog = false;
  };
  await run("set_favorites", batch);
  assert.equal(prompts.length, 1);
  assert.deepEqual(requests, []);
  assert.deepEqual(
    changes.map(([path]) => path),
    ["booths/a", "booths/b"],
  );
});

test("team menu scan cannot reuse approval after a subsequent switch to a read-only view", async (t) => {
  const { ctx, changes, prompts, run } = fixture(t);
  for (const b of ctx.t.booths) b.marked = true;
  ctx.scan = async (rows) =>
    rows.map((b) => ({
      id: b.id,
      candidates: [
        {
          text: "C109",
          confident: true,
          verified: true,
          menuUrl: "https://example.org/" + b.id,
          images: [],
        },
      ],
    }));
  const base = ctx.api;
  ctx.api = async (...args) => {
    const value = await base(...args);
    if (args[0] === "booths/a") ctx.viewGit = true;
    return value;
  };
  await assert.rejects(
    run("scan_menus", { ids: batch.ids, apply: true }),
    /已切换/,
  );
  assert.equal(prompts.length, 1);
  assert.deepEqual(
    changes.map(([path]) => path),
    ["booths/a"],
  );
});
