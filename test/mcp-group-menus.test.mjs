import { test } from "node:test";
import assert from "node:assert/strict";
import { groupMenuTool } from "../agent/mcpMenus.js";
import { valid } from "../agent/tools.js";
import { findGroupMenus } from "../src/mcpMenus.js";

function scenario(overrides, lookup) {
  const calls = [];
  const booths = overrides.map((values, i) => ({
    id: "b" + i,
    name: "Test " + i,
    marked: true,
    webId: String(i + 1),
    color: 8,
    priority: 1,
    day: 1,
    hall: "东1",
    space: "ア01a",
    note: "private note",
    ...values,
  }));
  const ctx = {
    t: { event: "C109", booths },
    scan(rows, signal, mode) {
      calls.push([mode, rows.map((b) => b.id)]);
      return lookup
        ? lookup(rows, signal)
        : rows.map(({ id }) => ({ id, status: "empty", candidates: [] }));
    },
  };
  return { ctx, calls };
}

test("MCP group lookup only accepts bounded read-only requests", () => {
  assert.equal(groupMenuTool.annotations.readOnlyHint, true);
  for (const args of [
    { apply: true },
    { ids: [] },
    { day: 0 },
    { color: 19 },
    { priority: 2 },
    { missing: "false" },
    { mode: "other" },
    { limit: 11 },
    { offset: -1 },
  ])
    assert.equal(valid(args, groupMenuTool.inputSchema), false);
  assert.equal(valid({}, groupMenuTool.inputSchema), true);
});

test("MCP group filters intersect before paging, keep link-only favorites and never expand empty pages", async () => {
  const { ctx, calls } = scenario([
    { marked: false },
    { imageUrl: "blob:local" },
    { day: 2 },
    { menuUrl: "https://example.org/menu" },
    { webId: null },
    { priority: 0 },
    { color: 9 },
    { corporate: true },
    {},
    {},
  ]);
  const args = {
    allMarked: true,
    source: "circle",
    day: 1,
    color: 8,
    priority: 1,
    missing: true,
    limit: 2,
  };
  const first = await findGroupMenus(args, ctx);
  assert.equal(first.total, 3);
  assert.equal(first.nextOffset, 2);
  assert.equal(first.totals.empty, 2);
  assert.doesNotMatch(JSON.stringify(first), /private note/);
  const last = await findGroupMenus({ ...args, offset: first.nextOffset }, ctx);
  assert.equal(last.nextOffset, null);
  assert.equal(
    (await findGroupMenus({ ...args, offset: 10 }, ctx)).results.length,
    0,
  );
  assert.equal(
    (await findGroupMenus({ ...args, source: "local" }, ctx)).total,
    1,
  );
  await assert.rejects(findGroupMenus({ allMarked: false }, ctx), /星标/);
  assert.deepEqual(calls, [
    ["auto", ["b3", "b8"]],
    ["auto", ["b9"]],
    ["auto", ["b4"]],
  ]);
});

const candidate = {
  menuUrl: "https://x.com/sample/status/42",
  images: ["https://pbs.twimg.com/media/sample"],
  text: "C109 お品書き ア01a",
  verified: true,
  confident: true,
};
test("MCP group drains deferred rows once progress is made, keys by id and separates uncertain results", async () => {
  const { ctx, calls } = scenario([{}, {}, {}, {}, {}, {}], (rows) =>
    rows.length === 5
      ? [
          { id: "b4", status: "deferred" },
          { id: "b2", status: "empty", fallback: true },
          {
            id: "b0",
            status: "ready",
            candidates: [{ ...candidate, text: "C108 お品書き" }],
          },
          {
            id: "b1",
            status: "ready",
            candidates: [
              ...Array(4).fill({ ...candidate, confident: false }),
              candidate,
            ],
          },
          { id: "wrong", status: "ready", candidates: [candidate] },
        ]
      : [{ id: "b4", status: "empty" }],
  );
  const result = await findGroupMenus({}, ctx);
  assert.deepEqual(calls, [
    ["auto", ["b0", "b1", "b2", "b3", "b4"]],
    ["auto", ["b4"]],
  ]);
  assert.deepEqual(result.totals, {
    hit: 1,
    review: 1,
    empty: 1,
    incomplete: 2,
  });
  assert.equal(result.nextOffset, 5);
  assert.equal(result.results[0].candidates[0].conflict, true);
  assert.equal(result.results[1].candidateCount, 5);
  assert.equal(result.results[1].candidates.length, 3);
  assert.equal(result.results[1].candidates[0].confident, true);
  assert.equal(result.results[3].status, "missing-result");
});

test("MCP group stops stalled batches and propagates cancellation", async () => {
  const { ctx, calls } = scenario([{}], () => [
    { id: "b0", status: "deferred" },
  ]);
  assert.equal((await findGroupMenus({}, ctx)).totals.incomplete, 1);
  assert.equal(calls.length, 1);
  const controller = new AbortController();
  ctx.scan = () => {
    controller.abort();
    throw Error("cancelled");
  };
  await assert.rejects(findGroupMenus({}, ctx, controller.signal), {
    name: "AbortError",
  });
});

test("MCP vision needs configured native support, isolates failed reads and demotes stale or conflicting evidence", async () => {
  const { ctx, calls } = scenario([{}, {}, {}, {}, {}], ([{ id }]) => {
    if (id === "b0") throw Error("private upstream error");
    const post = {
      ...candidate,
      confident: false,
      classification: "matches",
      evidence: "MENU | C109 | 価格表",
    };
    if (id === "b1") post.cachedAt = 123;
    if (id === "b2") post.evidence = "MENU | C109 | 2日目";
    if (id === "b3") post.evidence = "OTHER | C109";
    return [{ id, status: "ready", candidates: [post] }];
  });
  const args = { mode: "tools" };
  await assert.rejects(findGroupMenus(args, ctx), /mode=auto/);
  ctx.capabilities = { menuAgent: true, scan: true };
  await assert.rejects(findGroupMenus(args, ctx), /mode=auto/);
  ctx.modelSettings = () => ({
    base: "https://example.org/v1",
    model: "fixture",
  });
  ctx.menuWorkers = 3;
  const result = await findGroupMenus(args, ctx);
  assert.deepEqual(
    result.results.map((r) => r.state),
    ["incomplete", "review", "review", "review", "hit"],
  );
  assert.doesNotMatch(JSON.stringify(result), /private upstream error/);
  assert.equal(calls.length, 5);
  assert.ok(calls.every(([mode, ids]) => mode === "tools" && ids.length === 1));
});

test("MCP group ignores confidence for shared accounts, duplicate replies and ambiguous matches", async () => {
  const { ctx } = scenario(
    [
      { socialUrl: "https://x.com/sample" },
      {},
      {},
      { socialUrl: "https://twitter.com/Sample" },
    ],
    () => [
      { id: "b0", status: "ready", candidates: [candidate] },
      { id: "b1", status: "ready", candidates: [candidate] },
      { id: "b1", status: "ready", candidates: [candidate] },
      {
        id: "b2",
        status: "ready",
        candidates: [
          { ...candidate, menuUrl: "https://x.com/other/status/123" },
          { ...candidate, menuUrl: "https://x.com/other/status/456" },
        ],
      },
    ],
  );
  const result = await findGroupMenus({ limit: 3 }, ctx);
  assert.deepEqual(
    result.results.map((row) => row.state),
    ["review", "incomplete", "review"],
  );
  assert.equal(result.results[0].candidates[0].sharedAccount, true);
  assert.equal(result.results[1].candidateCount, 0);
});

test("MCP group does not attach results to a changed roster or identity", async () => {
  for (const mutate of [
    (t) => {
      t.id = "new";
    },
    (t) => {
      t.booths[0].marked = false;
    },
    (t) => {
      t.booths[0].space = "ア02b";
    },
  ]) {
    const { ctx } = scenario([{}], () => {
      mutate(ctx.t);
      return [{ id: "b0", status: "ready", candidates: [candidate] }];
    });
    await assert.rejects(findGroupMenus({}, ctx), /重新查找/);
  }
});

test("MCP group drives the real scanner through provider batch limits with synthetic menu and profile responses", async () => {
  const { scanMenusAI } = await import("../src/menuSearch.js");
  const { ctx } = scenario(
    Array.from({ length: 6 }, (_, i) => ({
      socialUrl: "https://x.com/group" + i,
    })),
  );
  const batches = [];
  const options = {
    base: "https://api.deepseek.com/v1",
    key: "fixture",
    model: "deepseek-v4-pro",
  };
  ctx.scan = (rows, signal, mode, progress) =>
    scanMenusAI(
      rows,
      ctx.t.event,
      options,
      signal,
      async (_, body) => {
        batches.push(body.handles);
        return [];
      },
      async (rows) =>
        rows.map(({ id }) => ({
          id,
          status: id === "b3" ? "blocked" : "empty",
          candidates: [],
        })),
      mode,
      progress,
    );
  const result = await findGroupMenus({}, ctx);
  assert.deepEqual(batches, [
    ["group0", "group1"],
    ["group2", "group3"],
    ["group4"],
  ]);
  assert.deepEqual(result.totals, {
    hit: 0,
    review: 0,
    incomplete: 1,
    empty: 4,
  });
  assert.equal(result.nextOffset, 5);
});

test("MCP group reader mode forwards explicit source routing without a model", async () => {
  const { ctx, calls } = scenario([{}]);
  const result = await findGroupMenus({ mode: "reader" }, ctx);
  assert.deepEqual(calls, [["reader", ["b0"]]]);
  assert.equal(result.mode, "reader");
});

test("MCP read-only dispatch pages past 100 favorites without truncation or writes", async () => {
  const { dispatchMcp } = await import("../src/mcpDispatch.js");
  const { ctx, calls } = scenario(Array.from({ length: 103 }, () => ({})));
  ctx.writable = false;
  const seen = [];
  let offset = 0;
  do {
    const result = await dispatchMcp("find_group_menus", { offset }, ctx);
    assert.equal(result.total, 103);
    seen.push(...result.results.map((r) => r.id));
    assert.ok(result.nextOffset === null || result.nextOffset > offset);
    offset = result.nextOffset;
  } while (offset !== null);
  assert.deepEqual(
    seen,
    ctx.t.booths.map((b) => b.id),
  );
  await assert.rejects(dispatchMcp("find_group_menus", { apply: true }, ctx));
  assert.equal(calls.length, 21);
});
