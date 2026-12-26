import test from "node:test";
import assert from "node:assert/strict";
import { dispatchMcp } from "../src/mcpDispatch.js";
import { discoverCircles } from "../src/mcpDiscovery.js";
import { tools } from "../agent/mcpTools.js";

const card = {
  name: "青星",
  day: 2,
  webId: "12",
  space: "ケ54a",
  marked: false,
};
const context = () => ({
  t: {
    id: "work",
    event: "C109",
    booths: [{ ...card, id: "local", marked: true, note: "private" }],
    items: [],
  },
  preferences: { include: "private", exclude: "private" },
  capabilities: { catalog: true, scan: true },
  isLocal: true,
  writable: true,
  modelSettings: () => ({ key: "private", searchMode: "exa" }),
  api: () => assert.fail("unexpected write"),
});

test("context never includes credentials, names or notes and keywords require opt-in", async () => {
  const ctx = context();
  const out = await dispatchMcp("get_context", {}, ctx);
  assert.doesNotMatch(JSON.stringify(out), /private|青星/);
  assert.equal(out.favorites.total, 1);
  assert.deepEqual(out.capabilities.previewModes, ["auto", "reader"]);
  assert.equal(
    (await dispatchMcp("get_context", { includePreferences: true }, ctx))
      .preferences.include,
    "private",
  );
  for (const name of [
    "get_context",
    "find_group_menus",
    "discover_circles",
    "preview_menus",
    "search_catalog",
    "verify_menu_post",
    "list_saved_menus",
    "get_catalog_profile",
    "read_menu_image",
  ]) {
    const tool = tools.find((t) => t.name === name);
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.ok(!tool.inputSchema.properties.apply);
    await assert.rejects(dispatchMcp(name, { apply: true }, ctx));
  }
});

test("preview is limited to explicit IDs, and read-only catalog never imports", async (t) => {
  const ctx = context();
  ctx.scan = async (booths) =>
    booths.map(({ id }) => ({ id, status: "empty", candidates: [] }));
  await assert.rejects(dispatchMcp("preview_menus", {}, ctx));
  await assert.rejects(
    dispatchMcp("preview_menus", { ids: Array(11).fill("local") }, ctx),
  );
  const out = await dispatchMcp("preview_menus", { ids: ["local"] }, ctx);
  assert.equal(out.updated, 0);
  assert.equal(out.summary.empty, 1);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ rows: [card] }),
  );
  const page = await dispatchMcp("search_catalog", { query: "青星" }, ctx);
  assert.equal(page.saved, null);
  assert.equal(page.results.length, 1);
});

test("discovery separates unverified web leads from dated, deduplicated and filtered placements", async () => {
  const calls = [];
  const source = {
    search: async (query) => {
      calls.push(query);
      return { results: [{ url: "https://example.org/" }, { unlinked: true }] };
    },
    catalog: async (args) => {
      calls.push(args);
      return {
        status: "ready",
        results: [
          card,
          { ...card, webId: "4", name: "排除" },
          { ...card, webId: "5", day: 1 },
          { ...card, webId: "6", marked: true },
          { ...card, webId: "7", marked: undefined },
          { ...card, webId: "8", name: "同人", description: "星図" },
        ],
      };
    },
  };
  const args = {
    query: "星図",
    names: ["青星", "排除"],
    exclude: ["4"],
    marked: false,
    day: 2,
    limit: 1,
  };
  const result = await discoverCircles(args, context(), undefined, source);
  assert.equal(result.web.results.length, 1);
  assert.deepEqual(calls, [
    "C109 星図",
    ...["星図", "青星", "排除"].map((query) => ({
      query,
      marked: false,
      day: 2,
    })),
  ]);
  assert.equal(result.matched, 2);
  assert.equal(result.results[0].webId, "8");
  assert.equal(result.nextOffset, 1);
  const next = await discoverCircles(
    { ...args, offset: 1 },
    context(),
    undefined,
    source,
  );
  assert.equal(next.results[0].evidence, "identityOnly");
  assert.equal(next.nextOffset, null);
  assert.equal(
    (
      await discoverCircles(
        { ...args, requireTopic: true },
        context(),
        undefined,
        source,
      )
    ).matched,
    1,
  );
});

test("explicit live profile lookup adds evidence without using private history", async (t) => {
  const ctx = context();
  ctx.profileForChat = async (row) => ({
    description: "星図",
    circleNote: "private",
  });
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ rows: [card] }),
  );
  const result = await dispatchMcp(
    "discover_circles",
    {
      query: "星図",
      names: ["青星"],
      catalogOnly: true,
      profileLimit: 1,
      requireTopic: true,
    },
    ctx,
  );
  assert.equal(result.profiles.confirmed, 1);
  assert.deepEqual(result.results[0].matchedFields, ["description"]);
  assert.doesNotMatch(JSON.stringify(result), /private/);
  assert.equal(result.web.status, "skipped");
});

test("failed sources never fall back to local matches and cancellation stops the next screen", async () => {
  const ctx = context();
  const fail = async () => {
    throw Error("private");
  };
  const out = await discoverCircles({ query: "青星" }, ctx, undefined, {
    search: fail,
    catalog: fail,
  });
  assert.equal(out.partial, true);
  assert.deepEqual(out.results, []);
  assert.doesNotMatch(JSON.stringify(out), /private/);
  const ctrl = new AbortController();
  let count = 0;
  await assert.rejects(
    discoverCircles({ query: "青星", names: ["test"] }, ctx, ctrl.signal, {
      search: fail,
      catalog: async () => {
        count++;
        ctrl.abort();
        return { results: [] };
      },
    }),
    { name: "AbortError" },
  );
  assert.equal(count, 1);
});

test("ongoing MCP calls see newly rendered favorites and revoked permissions", async () => {
  const { dispatchInWorkspace } = await import("../src/mcpDispatch.js");
  let ctx = context();
  const initial = ctx;
  ctx.scan = async () => {
    ctx = { ...initial, t: { ...initial.t, booths: [] } };
    return [];
  };
  await assert.rejects(
    dispatchInWorkspace("find_group_menus", {}, () => ctx),
    /范围已变更/,
  );
  ctx = context();
  ctx.scan = async () => {
    ctx = { ...ctx, t: { ...ctx.t, id: "other" } };
    return [];
  };
  await assert.rejects(
    dispatchInWorkspace("preview_menus", { ids: ["local"] }, () => ctx),
    /工作区已切换/,
  );
  ctx = context();
  ctx.api = async (path) => {
    assert.equal(path, "team");
    ctx = { ...ctx, writable: false };
    return ctx.t;
  };
  await assert.rejects(
    dispatchInWorkspace(
      "update_menu",
      { id: "local", menuUrl: "https://example.org/post" },
      () => ctx,
    ),
    /只读/,
  );
});

test("a richer duplicate adds topic evidence and cannot resurrect an excluded author", async () => {
  const args = {
    catalogOnly: true,
    query: "星図",
    names: ["青星", "別名"],
    exclude: ["作者A"],
  };
  const run = (author) =>
    discoverCircles(args, context(), undefined, {
      catalog: async ({ query }) => ({
        status: "ready",
        results: [
          query === "青星" ? { ...card, author, description: "星図" } : card,
        ],
      }),
    });
  assert.equal((await run("作者A")).matched, 0);
  const result = await run("作者B");
  assert.equal(result.matched, 1);
  assert.equal(result.results[0].evidence, "keyword");
  assert.equal(result.results[0].author, "作者B");
});

test("MCP local details and search do not reveal private or signed media URLs", async () => {
  const ctx = context();
  ctx.preferences = {};
  Object.assign(ctx.t.booths[0], {
    menuUrl: "https://127.0.0.1/test?token=secret",
    imageUrl: "http://localhost:4317/media/secret",
    socialUrl: "https://example.org/?signature=secret",
  });
  for (const name of [
    "search_circles",
    "recommend_circles",
    "list_saved_menus",
    "get_circle",
  ]) {
    const out = await dispatchMcp(
      name,
      name === "get_circle" ? { id: "local" } : {},
      ctx,
    );
    assert.doesNotMatch(JSON.stringify(out), /secret|localhost|127\.0\.0\.1/);
    assert.equal((out.results?.[0] || out).hasMenu, true);
  }
});
