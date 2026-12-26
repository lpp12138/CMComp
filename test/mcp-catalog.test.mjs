import test from "node:test";
import assert from "node:assert/strict";
import { dispatchTool } from "../src/agent.js";

const card = {
  webId: "23",
  day: 2,
  space: "ア16ab",
  name: "月見",
  author: "うさぎ",
  genre: "創作",
  description: "月の写真集",
  favoriteColor: 0,
  menuUrl: "https://example.org/menu",
  imageUrl: "https://example.org/image",
  socialUrls: ["javascript:private", "https://example.org/author"],
  circleNote: "private",
  pr: ["private"],
  images: ["data:image/jpeg;base64,private"],
  revision: "private",
};

function setup(t, response) {
  const requests = [];
  const writes = [];
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    assert.equal(url, "/api/agent/webcatalog");
    requests.push(JSON.parse(body));
    return Response.json(response);
  });
  const ctx = {
    t: { event: "C109" },
    isLocal: true,
    writable: true,
    api: async (...args) => {
      writes.push(args);
      return { added: 1 };
    },
    load: async () => {},
  };
  return {
    run: (args) => dispatchTool("web_catalog", args, ctx),
    requests,
    writes,
    ctx,
  };
}

test("MCP catalog keeps public evidence while dropping private and image payloads", async (t) => {
  const { run, requests, writes } = setup(t, {
    status: "ready",
    more: true,
    rows: [card],
    message: "private",
  });
  const result = await run({ query: " 月見 ", day: 2 });
  assert.deepEqual(requests, [
    { action: "search", query: "月見", day: 2, chat: true },
  ]);
  assert.deepEqual(writes, []);
  assert.equal(result.scope, "screen");
  assert.equal(result.more, true);
  assert.equal(result.source, "Circle.ms");
  assert.doesNotMatch(JSON.stringify(result), /private/);
  const row = result.results[0];
  assert.equal(row.circleUrl, "https://webcatalog.circle.ms/circle/23");
  assert.equal(row.cuts, 1);
  assert.deepEqual(row.socialUrls, ["https://example.org/author"]);
  for (const key of [
    "author",
    "name",
    "genre",
    "description",
    "menuUrl",
    "imageUrl",
    "space",
  ])
    assert.equal(row[key], card[key]);
});

test("MCP catalog filters by day and observed star before limiting imports", async (t) => {
  const { run, writes } = setup(t, {
    rows: [
      { ...card, webId: "11", day: 1 },
      { ...card, webId: "12", favoriteColor: 1 },
      { ...card, webId: "13", favoriteColor: undefined },
      { ...card, webId: "14", day: undefined },
      card,
      { ...card, webId: "24" },
    ],
  });
  const result = await run({ marked: false, day: 2, limit: 1, apply: true });
  assert.equal(result.matched, 2);
  assert.equal(result.unknownFavorites, 1);
  assert.equal(result.invalid, 1);
  assert.deepEqual(
    result.results.map((row) => row.webId),
    ["23"],
  );
  assert.deepEqual(writes, [["webcatalog", "POST", { rows: [card] }]]);
  const starred = await run({ marked: true });
  assert.deepEqual(
    starred.results.map((row) => row.webId),
    ["12"],
  );
  const missing = await run({ day: 3, apply: true });
  assert.equal(missing.matched, 0);
  assert.equal(missing.saved, null);
  assert.equal(writes.length, 1);
});

test("MCP catalog rejects connection failures and wrong events without importing stale cards", async (t) => {
  const response = { rows: [card] };
  const { run, writes, ctx, requests } = setup(t, response);
  for (const status of [
    "login",
    "wrongEvent",
    "limited",
    "paused",
    "idle",
    "empty",
    "unavailable",
  ]) {
    response.status = status;
    await assert.rejects(run({ apply: true }));
  }
  ctx.t.event = "C110";
  await assert.rejects(run({}), /尚未开放/);
  assert.equal(requests.length, 7);
  assert.deepEqual(writes, []);
});

test("MCP catalog distinguishes a truly empty screen from a failed parse", async (t) => {
  const response = { status: "ready", visibleIds: ["22"], rows: [] };
  const { run, writes, requests } = setup(t, response);
  await assert.rejects(run({ query: " ", apply: true }), /搜索词/);
  assert.equal(requests.length, 0);
  await assert.rejects(run({ apply: true }), /解析/);
  response.visibleIds = [];
  const result = await run({ day: 2 });
  assert.equal(result.matched, 0);
  assert.deepEqual(result.results, []);
  assert.deepEqual(writes, []);
});
