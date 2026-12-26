import assert from "node:assert/strict";
import { test } from "node:test";
import { runAgentTurn } from "../src/agentChat.js";
import { preferenceCuts } from "../src/preferenceCuts.js";

const tool = (name, args) => ({
  id: "synthetic",
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});
const menu = tool("read_menu_image", { id: "test" });
const image = () => new Response(new Blob(["CUT"], { type: "image/png" }));
function fixture(t) {
  const row = {
    id: "test",
    name: "花",
    day: 1,
    hall: "东1",
    space: "ケ54a",
    marked: true,
    color: 2,
    imageUrl: "https://example.test/menu.png",
    thumbnailUrl: "https://example.test/cut.png",
  };
  const ctx = {
    t: { id: "personal", event: "C109", booths: [row], items: [] },
    isLocal: true,
    viewGit: false,
    capabilities: { starredCuts: true },
  };
  const requests = [];
  const fetch = t.mock.method(globalThis, "fetch", async () => image());
  const approve = t.mock.fn(() => true);
  const run = (options = {}) =>
    runAgentTurn({
      question: "读这张品书",
      getContext: () => ctx,
      signal: new AbortController().signal,
      approve,
      complete: async ({ messages }) => {
        requests.push(structuredClone(messages));
        return requests.length === 1 && !options.analyzeStars
          ? { tool_calls: [menu] }
          : { content: "结束" };
      },
      ...options,
    });
  return { row, ctx, requests, fetch, approve, run };
}

const hasMedia = (requests) => JSON.stringify(requests).includes("base64,");

test("unsafe menu sources never appear in approval previews or issue image requests", async (t) => {
  for (const url of [
    "file:///photo.png",
    "javascript:noop",
    "/api/menu",
    "//example.test/img",
    "https://name:pass@example.test/p",
    "https://cdn.example.test/img?token=secret",
    "https://example.test/api/local.png",
    "http://localhost./a",
    "http://127.0.0.1/a",
    "http://[::1]/a",
    "http://192.168.1.2/a",
    "data:image/svg+xml;base64,QQ==",
  ]) {
    const { row, requests, fetch, approve, run } = fixture(t);
    row.imageUrl = url;
    await run();
    assert.equal(approve.mock.callCount(), 0, url);
    assert.equal(fetch.mock.callCount(), 0, url);
    assert.equal(hasMedia(requests), false, url);
    fetch.mock.restore();
  }
});

test("preference snapshot excludes unsafe sources, linked menu variants and duplicate sides", async (t) => {
  const { ctx, row, fetch } = fixture(t);
  ctx.t.booths = [
    { ...row, thumbnailUrl: row.imageUrl + "#fragment" },
    { ...row, id: "local", thumbnailUrl: "http://localhost:8080/menu" },
    { ...row, id: "menu", thumbnailUrl: "https://example.test:443/menu.png" },
    { ...row, id: "good", secondThumbnailUrl: row.thumbnailUrl + "#a" },
  ];
  const result = await preferenceCuts(ctx);
  assert.deepEqual(
    result.images.map((i) => i.id),
    ["good"],
  );
  assert.equal(fetch.mock.callCount(), 0);
});

test("approved public image is read once without credentials, redirects or referrer", async (t) => {
  const { requests, fetch, approve, run } = fixture(t);
  await run();
  assert.equal(approve.mock.callCount(), 1);
  assert.equal(fetch.mock.callCount(), 1);
  const options = fetch.mock.calls[0].arguments[1];
  assert.equal(options.credentials, "omit");
  assert.equal(options.redirect, "error");
  assert.equal(options.referrerPolicy, "no-referrer");
  assert.equal(hasMedia(requests), true);
});

test("declining an image prevents retries from fetching it without an approval", async (t) => {
  const { requests, fetch, run } = fixture(t);
  let seen = 0;
  await run({
    approve: () => {
      seen++;
      return false;
    },
  });
  assert.equal(seen, 1);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(hasMedia(requests), false);
});

test("approval cannot follow an in-place booth identity change", async (t) => {
  const { row, requests, fetch, run } = fixture(t);
  await run({
    approve: () => {
      row.space = "ケ55a";
      return true;
    },
  });
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(hasMedia(requests), false);
});
test("a replaced menu cannot send stale bytes from a pending offline cache read", async (t) => {
  const { row, requests, fetch, run } = fixture(t);
  const old = globalThis.caches;
  t.after(() => {
    if (old) globalThis.caches = old;
    else delete globalThis.caches;
  });
  globalThis.caches = {
    async match() {
      row.imageUrl = "https://example.test/other.png";
      return image();
    },
  };
  await run();
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(hasMedia(requests), false);
});

for (const [label, change] of [
  ["thumbnail removed", (row) => delete row.thumbnailUrl],
  ["star removed", (row) => (row.marked = false)],
  ["same local ID reused", (row) => (row.name = "雪")],
  ["thumbnail promoted to menu", (row) => (row.imageUrl = row.thumbnailUrl)],
]) {
  test("preference image skipped during read when " + label, async (t) => {
    const { row, requests, fetch, run } = fixture(t);
    fetch.mock.mockImplementation(async () => {
      change(row);
      return image();
    });
    await run({ analyzeStars: true });
    assert.equal(hasMedia(requests), false);
  });
}
test("revoking permission during the second image read prevents the entire submission", async (t) => {
  const { ctx, row, requests, fetch, run } = fixture(t);
  row.secondThumbnailUrl = "https://example.test/second.png";
  fetch.mock.mockImplementation(async (url) => {
    if (url === row.secondThumbnailUrl) ctx.capabilities.starredCuts = false;
    return image();
  });
  await assert.rejects(run({ analyzeStars: true }), /权限已变更/);
  assert.equal(requests.length, 0);
});

test("a menu removed after an accepted request is never resent during subsequent tool rounds", async (t) => {
  const { row, run } = fixture(t);
  let turns = 0;
  await assert.rejects(
    run({
      complete: async ({ messages }) => {
        turns++;
        if (turns === 1) return { tool_calls: [menu] };
        assert.ok(hasMedia(messages));
        row.imageUrl = "";
        return { tool_calls: [tool("get_circle", { id: row.id })] };
      },
    }),
    /摊位数据已变化/,
  );
  assert.equal(turns, 2);
});

test("a cancellation during image loading never reaches the model", async (t) => {
  const { fetch, requests, run } = fixture(t);
  const ctrl = new AbortController();
  fetch.mock.mockImplementation(async () => {
    ctrl.abort();
    return image();
  });
  await assert.rejects(run({ analyzeStars: true, signal: ctrl.signal }), {
    name: "AbortError",
  });
  assert.equal(requests.length, 0);
});

test("permission revoked during an offline miss stops fallback to the network", async (t) => {
  const { ctx, fetch, requests, run } = fixture(t);
  const old = globalThis.caches;
  t.after(() => {
    if (old) globalThis.caches = old;
    else delete globalThis.caches;
  });
  globalThis.caches = {
    async match() {
      ctx.capabilities.starredCuts = false;
      return undefined;
    },
  };
  await assert.rejects(run({ analyzeStars: true }), /权限已变更/);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(requests.length, 0);
});

test("revoking permission during a Circle backfill prevents saving or querying another block", async (t) => {
  const { ctx, row, requests, fetch, run } = fixture(t);
  row.thumbnailUrl = "";
  row.webId = "97";
  ctx.t.booths.push({ ...row, id: "second", space: "ア31a", webId: "98" });
  ctx.capabilities.catalog = true;
  ctx.api = t.mock.fn();
  fetch.mock.mockImplementation(async (path, { body }) => {
    const { spaces } = JSON.parse(body);
    ctx.capabilities.starredCuts = false;
    return Response.json({
      status: "ready",
      rows: ctx.t.booths
        .filter((b) => spaces.includes(b.space.slice(0, -1)))
        .map((b) => ({ ...b, images: ["data:image/png;base64,QQ=="] })),
    });
  });
  await assert.rejects(run({ analyzeStars: true }), /权限已变更/);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(ctx.api.mock.callCount(), 0);
  assert.equal(requests.length, 0);
});
