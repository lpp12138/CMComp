import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../server.mjs";
import { personalApi as api } from "../src/personal.js";
import { dispatchTool, scanSocial } from "../src/agent.js";

// Import the gateway's sync helper with a private cache, independent of the
// browser user's rate limits, previous scans and any locally configured keys.
const cache = mkdtempSync(join(tmpdir(), "cmcomp-agent-"));
const previous = process.env.XDG_CACHE_HOME;
process.env.XDG_CACHE_HOME = cache;
try {
  await import("../agent/gateway.mjs");
} finally {
  if (previous === undefined) delete process.env.XDG_CACHE_HOME;
  else process.env.XDG_CACHE_HOME = previous;
}
test.after(() => rmSync(cache, { recursive: true, force: true }));

async function listen(t, server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return "http://127.0.0.1:" + server.address().port;
}

// Resolve browser-style /api requests against the real local gateway and
// allow the gateway to reach only the local model stub and in-memory feed.
async function gateway(t, { model, feed, tweet } = {}) {
  const base = await listen(t, createApp(undefined, { CMCOMP_MODE: "web" }));
  const native = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const dest = new URL(url, base);
    if (dest.origin === base || dest.origin === model)
      return native(dest, opts);
    if (dest.origin === "https://public.api.bsky.app" && feed)
      return Response.json({ feed: feed(dest.searchParams.get("actor")) });
    if (dest.origin === "https://cdn.syndication.twimg.com" && tweet)
      return Response.json(tweet(dest.searchParams.get("id")));
    throw Error("Unexpected external URL: " + dest.origin);
  });
}

const empty = await api("backup");
test.beforeEach(() => api("restore", "POST", empty));

async function workspace() {
  await api("favorites", "POST", {
    rows: [
      {
        sourceId: "C109:111",
        day: 1,
        name: "ブルアカ",
        description: "ブルーアーカイブ",
        space: "ア16",
        color: 2,
        socialUrl: "https://bsky.app/profile/sample.example",
      },
      {
        sourceId: "C109:112",
        day: 3,
        name: "Game",
        space: "A01",
        color: 7,
        description: "蔚蓝档案",
      },
    ],
  });
  const ctx = {
    isLocal: true,
    writable: true,
    api,
    preferences: { colors: [7] },
    load: async () => {
      ctx.t = await api("team");
    },
    scan: (booths, signal) => scanSocial(booths, "C109", signal),
  };
  await ctx.load();
  return ctx;
}

test("tool dispatch reads, locates, ranks and writes actual personal favorites and purchases", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url, "/api/agent/webcatalog");
    const data = JSON.parse(opts.body);
    assert.equal(data.action, "favorite");
    calls.push(data);
    return Response.json({
      webId: "123",
      marked: data.marked,
      color: data.color || 0,
      circleNote: data.circleNote || "",
    });
  });
  const ctx = await workspace();
  const [first, second] = ctx.t.booths;
  const id = first.id;
  const call = (name, args) => dispatchTool(name, args, ctx);
  const { results, total } = await call("recommend_circles", { limit: 1 });
  assert.equal(total, 2);
  assert.deepEqual(
    results.map((b) => b.id),
    [second.id],
  );
  const page = await call("recommend_circles", { offset: 1, limit: 1 });
  assert.equal(page.total, 2);
  assert.deepEqual(
    page.results.map((b) => b.id),
    [first.id],
  );
  ctx.showOnMap = (b) => {
    ctx.selected = b.id;
  };
  await call("locate_circle", { id });
  assert.equal(ctx.selected, id);
  await assert.rejects(
    call("set_progress", { id, progress: "other" }),
    /进度备注/,
  );
  await call("set_progress", {
    id,
    progress: "other",
    progressNote: "等待再贩",
  });
  const current = await call("get_circle", { id });
  assert.equal(current.progressNote, "等待再贩");
  assert.equal(current.progressBy, "我");
  await call("set_mark", { id, marked: false });
  assert.deepEqual(
    (
      await call("search_circles", { marked: false, hasMenu: false })
    ).results.map((b) => b.id),
    [id],
  );
  await call("edit_favorite", { id, color: 18, circleNote: "新刊" });
  const b = await call("get_circle", { id });
  assert.equal(b.circleNote, "新刊");
  assert.equal(b.color, 18);
  assert.equal(b.marked, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].marked, false);
  assert.equal(calls[1].webId, "123");
  assert.equal(calls[1].color, 18);
  assert.equal(ctx.t.booths[0].circleDirty, false);
  const rows = [
    { name: "画集", quantity: 2, price: 1200 },
    { name: "缶バッジ", quantity: 1, price: 100 },
  ];
  await call("add_items", { boothId: id, rows });
  assert.deepEqual(
    (await call("list_items", { boothId: id })).map(
      ({ name, quantity, price }) => ({ name, quantity, price }),
    ),
    rows,
  );
  assert.deepEqual(await call("list_items", { boothId: second.id }), []);
  assert.equal((await api("team")).items.length, 2);
});

test("manual updates preserve uploaded photos, skip stale entries and require a source link", async () => {
  const ctx = await workspace();
  const { id } = ctx.t.booths[0];
  const { imageUrl } = await api(
    "booths/" + id + "/image",
    "POST",
    new Blob(["photo"], { type: "image/png" }),
  );
  await ctx.load();
  const update = (args) => dispatchTool("update_menu", { id, ...args }, ctx);
  await assert.rejects(
    update({ imageUrl: "https://example.test/image.png" }),
    /链接/,
  );
  const patch = {
    menuUrl: "https://example.test/post",
    imageUrl: "https://example.test/cover.png",
  };
  assert.equal((await update(patch)).updated, 1);
  assert.equal(ctx.t.booths[0].imageUrl, imageUrl);
  assert.equal(ctx.t.booths[0].menuUrl, patch.menuUrl);
  await api("booths/" + id, "PATCH", { menuUrl: "https://example.test/new" });
  assert.equal(
    (await update({ menuUrl: "https://example.test/old" })).updated,
    0,
  );
  assert.equal(
    (await api("team")).booths[0].menuUrl,
    "https://example.test/new",
  );
});

test("scan previews missing links, auto-applies only a confirmed current edition and reuses the cache", async (t) => {
  const requests = [];
  const image = "https://cdn.bsky.app/img/sample.jpg";
  await gateway(t, {
    feed: (actor) => {
      requests.push(actor);
      return ["C109 お品書き", "C108 お品書き"].map((text, i) => ({
        post: {
          uri: "at://did:sample/app.bsky.feed.post/record" + i,
          author: { handle: actor },
          record: { text },
          embed: { images: [{ fullsize: image }] },
        },
      }));
    },
  });
  const ctx = await workspace();
  const scan = (apply) => dispatchTool("scan_menus", { apply }, ctx);
  ctx.writable = false;
  const preview = await scan(false);
  assert.equal(preview.updated, 0);
  assert.equal(preview.results[1].status, "missing");
  assert.deepEqual(
    preview.results[0].candidates.map((c) => c.confident),
    [true, false],
  );
  assert.equal((await api("team")).booths[0].menuUrl, "");
  await assert.rejects(scan(true), /只读/);
  ctx.writable = true;
  assert.equal((await scan(true)).updated, 1);
  assert.equal(
    ctx.t.booths[0].menuUrl,
    "https://bsky.app/profile/sample.example/post/record0",
  );
  assert.equal(ctx.t.booths[0].imageUrl, image);
  assert.equal(ctx.t.booths[1].menuUrl, "");
  assert.equal((await scan(true)).updated, 0);
  const { id } = ctx.t.booths[0];
  await api("booths/" + id, "PATCH", {
    menuUrl: "",
    imageUrl: "",
    marked: false,
  });
  await ctx.load();
  const direct = await dispatchTool(
    "scan_menus",
    { ids: [id, id], apply: true },
    ctx,
  );
  assert.equal(direct.results.length, 1);
  assert.equal(direct.updated, 0);
  assert.equal((await api("team")).booths[0].menuUrl, "");
  assert.deepEqual(requests, ["sample.example"]);
});

test("read-only sessions and merged GitHub views reject mutations before invoking a tool", async () => {
  const ctx = await workspace();
  const { id } = ctx.t.booths[0];
  for (const mode of [{ writable: false }, { writable: true, viewGit: true }]) {
    for (const name of [
      "update_menu",
      "scan_menus",
      "set_mark",
      "edit_favorite",
      "add_items",
    ])
      await assert.rejects(
        dispatchTool(
          name,
          { id, apply: true, marked: false },
          { ...ctx, ...mode },
        ),
        /只读/,
      );
  }
  assert.equal((await api("team")).booths[0].marked, true);
});

test("web catalog previews without writes and applies only to a writable personal library", async (t) => {
  const requests = [],
    stored = [];
  const rows = [
    {
      webId: "1",
      name: "例",
      day: 3,
      space: "ア16ab",
      images: ["data:image/jpeg;base64,YWJj"],
    },
  ];
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    assert.equal(url, "/api/agent/webcatalog");
    requests.push(JSON.parse(body));
    return Response.json({ rows, message: "ok" });
  });
  const ctx = {
    isLocal: true,
    api: async (...args) => {
      stored.push(args);
      return { added: 1 };
    },
    load: async () => {},
  };
  const run = (args) => dispatchTool("web_catalog", args, ctx);
  const result = await run({ query: " 例 ", day: 3 });
  await run({ day: 2 });
  assert.equal(result.results[0].cuts, 1);
  assert.equal(result.results[0].images, undefined);
  assert.equal(stored.length, 0);
  await assert.rejects(run({ apply: true }), /只读/);
  ctx.writable = true;
  assert.equal((await run({ apply: true })).saved.added, 1);
  assert.deepEqual(stored, [["webcatalog", "POST", { rows }]]);
  ctx.isLocal = false;
  await assert.rejects(run({}), /个人版/);
  assert.deepEqual(requests, [
    { action: "search", query: "例", day: 3, chat: true },
    { action: "search", day: 2, chat: true },
    { action: "read" },
  ]);
});

test("an unverified Circle.ms response cannot clear a personal star or shopping note", async (t) => {
  const ctx = await workspace(),
    b = ctx.t.booths[0];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      marked: true,
      color: 2,
      webId: "99",
      circleNote: "unverified",
    }),
  );
  await assert.rejects(
    dispatchTool("set_mark", { id: b.id, marked: false }, ctx),
    /回读/,
  );
  assert.deepEqual((await api("team")).booths[0], b);
});

test("a disconnected agent cannot shadow Circle favorites with a local star", async () => {
  const ctx = await workspace();
  ctx.capabilities = { catalog: false };
  const b = ctx.t.booths[0];
  await assert.rejects(
    dispatchTool("set_mark", { id: b.id, marked: false }, ctx),
    /请连接 Circle/,
  );
  await assert.rejects(
    dispatchTool("edit_favorite", { id: b.id, color: 2 }, ctx),
    /请连接 Circle/,
  );
  assert.deepEqual((await api("team")).booths[0], b);
});

test("desktop subscription list and Grok searches stay on the configured relay", async (t) => {
  const paths = [];
  const relay = createServer((req, res) => {
    paths.push(req.url);
    assert.equal(req.headers.authorization, "Bearer fixture");
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify(
        req.method === "GET"
          ? { data: [{ id: "vendor/grok" }] }
          : { output: [{ type: "web_search_call", status: "completed" }] },
      ),
    );
  });
  const model = await listen(t, relay);
  await gateway(t, { model });
  const { agentRequest } = await import("../src/agent.js");
  const config = { base: model + "/team/v1", key: "fixture" };
  const { models } = await agentRequest("models", config);
  assert.equal(models[0].id, "vendor/grok");
  const result = await dispatchTool(
    "web_search",
    { query: "C109" },
    {
      modelSettings: () => ({
        ...config,
        model: models[0].id,
        searchMode: "xai",
      }),
    },
    new AbortController().signal,
  );
  assert.deepEqual(result.results, []);
  assert.deepEqual(paths, ["/team/v1/models", "/team/v1/responses"]);
});

test("Grok X menu preview through gateway verifies original image before applying once", async (t) => {
  const { agentRequest } = await import("../src/agent.js");
  const { scanMenusAI } = await import("../src/menuSearch.js");
  let searches = 0;
  const model = await listen(
    t,
    createServer((req, res) => {
      if (req.url === "/v1/chat/completions")
        return res.end(
          JSON.stringify({ choices: [{ message: { content: "[1]" } }] }),
        );
      searches++;
      assert.equal(req.url, "/v1/responses");
      res.end(
        JSON.stringify({
          output: [
            {
              type: "message",
              content: [
                {
                  type: "output_text",
                  text: "https://x.com/artist/status/123",
                  annotations: [
                    { type: "url_citation", url: "https://x.com/i/status/123" },
                  ],
                },
              ],
            },
          ],
        }),
      );
    }),
  );
  const image = "https://pbs.twimg.com/media/fixture.jpg";
  await gateway(t, {
    model,
    tweet: (id) => ({
      id_str: id,
      user: { screen_name: "artist" },
      text: "C109 お品書き",
      photos: [{ url: image }],
    }),
  });
  const ctx = await workspace();
  const id = ctx.t.booths[0].id;
  await api("booths/" + id, "PATCH", { socialUrl: "https://x.com/artist" });
  await ctx.load();
  ctx.writable = true;
  ctx.scan = (booths, signal) =>
    scanMenusAI(
      booths,
      "C109",
      { base: model + "/v1", model: "grok-4.7-latest", searchMode: "xai" },
      signal,
      agentRequest,
    );
  const scan = (apply) => dispatchTool("scan_menus", { ids: [id], apply }, ctx);
  assert.equal((await scan(false)).results[0].candidates[0].confident, true);
  assert.equal((await api("team")).booths[0].imageUrl, "");
  assert.equal((await scan(true)).updated, 1);
  assert.equal((await api("team")).booths[0].imageUrl, image);
  assert.equal((await scan(true)).updated, 0);
  assert.equal(searches, 1);
});

test("tool dispatch enforces schema before invoking a connector", async () => {
  for (const [name, args] of [
    ["scan_menus", { apply: "false" }],
    ["search_circles", { limit: -1 }],
    ["web_search", { query: "a".repeat(101) }],
    ["update_menu", { id: "a", menuUrl: "ftp://example.org" }],
  ])
    await assert.rejects(
      dispatchTool(name, args, { writable: true }),
      /工具参数/,
    );
  const t = { booths: [], items: [{ boothId: "lost", name: "art book" }] };
  const [item] = await dispatchTool("list_items", {}, { t });
  assert.equal(item.name, "art book");
});

test("agent edits cannot consume an outstanding manual favorite revision", async (t) => {
  const ctx = await workspace();
  const { id } = ctx.t.booths[0];
  await api("favoritePending/" + id, "PATCH", { color: 5, circleNote: "手动备注" });
  await ctx.load();
  const before = await api("team");
  assert.ok(before.booths[0].favoritePending);
  const send = t.mock.method(globalThis, "fetch", async () => {
    throw Error("unexpected request");
  });
  await assert.rejects(
    dispatchTool("set_mark", { id, marked: false }, ctx),
    /待同步/,
  );
  await assert.rejects(
    dispatchTool("edit_favorite", { id, color: 18 }, ctx),
    /待同步/,
  );
  assert.equal(send.mock.callCount(), 0);
  assert.deepEqual(await api("team"), before);
});
