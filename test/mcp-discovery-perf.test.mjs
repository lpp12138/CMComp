import assert from "node:assert/strict";
import test from "node:test";
import { discoverCircles } from "../src/mcpDiscovery.js";

function context() {
  return {
    t: { id: "current", event: "C109", me: { id: "alice" } },
    isLocal: true,
  };
}
const card = {
  webId: "42",
  name: "星図 Garden",
  day: 2,
  space: "ケ54a",
  marked: false,
};
const screen = (...results) => ({ status: "ready", results });
const never = () => new Promise(() => {});

test("equivalent lookup terms share a screen while word boundaries remain distinct", async () => {
  const requests = [];
  const result = await discoverCircles(
    {
      query: "星図 Garden",
      names: ["星図　ＧＡＲＤＥＮ", "星図  garden", "星図Garden"],
      catalogOnly: true,
    },
    context(),
    undefined,
    {
      catalog: async ({ query }) => {
        requests.push(query);
        return screen(card);
      },
    },
  );
  assert.deepEqual(requests, ["星図 Garden", "星図Garden"]);
  assert.deepEqual(result.results[0].foundBy, requests);
  assert.equal(result.matched, 1);
});

test(
  "public search overlaps profile reads without concurrent catalog calls or stale image associations",
  { timeout: 3000 },
  async () => {
    const ctx = context();
    const order = [];
    const web = Promise.withResolvers();
    const menuUrl = "https://example.org/new";
    const socialUrl = "https://example.org/creator";
    ctx.profileForChat = async () => {
      order.push("profile");
      web.resolve({ results: [{ url: "https://example.org/lead" }] });
      return { description: "宇宙", menuUrl, socialUrls: [socialUrl] };
    };
    const result = await discoverCircles(
      {
        query: "宇宙",
        names: ["星図 Garden"],
        profileLimit: 1,
        requireTopic: true,
      },
      ctx,
      undefined,
      {
        search: () => {
          order.push("web");
          return web.promise;
        },
        catalog: async ({ query }) => {
          order.push(query);
          await Promise.resolve();
          order.push("done");
          return screen({
            ...card,
            menuUrl: "https://example.org/old",
            imageUrl: "https://example.org/old.png",
            socialUrl: "https://example.org/oldaccount",
          });
        },
      },
    );
    assert.deepEqual(order, [
      "web",
      "宇宙",
      "done",
      "星図 Garden",
      "done",
      "profile",
    ]);
    assert.equal(result.web.status, "leads");
    assert.equal(result.profiles.confirmed, 1);
    assert.equal(result.results[0].menuUrl, menuUrl);
    assert.equal(result.results[0].socialUrl, socialUrl);
    assert.equal(result.results[0].imageUrl, undefined);
    assert.deepEqual(result.results[0].matchedFields, ["description"]);
  },
);

test(
  "cancellation settles even when catalog, web and profile adapters ignore their signal",
  { timeout: 3000 },
  async () => {
    for (const phase of ["catalog", "search", "profile"]) {
      const ctrl = new AbortController();
      const ctx = context();
      const hang = () => {
        queueMicrotask(() => ctrl.abort());
        return never();
      };
      ctx.profileForChat = phase === "profile" ? hang : async () => ({});
      const run = discoverCircles(
        { query: "星図", profileLimit: 1 },
        ctx,
        ctrl.signal,
        {
          search: phase === "search" ? hang : never,
          catalog: phase === "catalog" ? hang : async () => screen(card),
        },
      );
      await assert.rejects(run, { name: "AbortError" });
    }
  },
);

test(
  "late providers cannot race the next request or mutate a partial result",
  { timeout: 3000 },
  async (t) => {
    const clocks = new Map();
    t.mock.method(AbortSignal, "timeout", (ms) => {
      const clock = new AbortController();
      clocks.set(ms, clock);
      return clock.signal;
    });
    const started = [];
    const late = Promise.withResolvers();
    const ctx = context();
    ctx.profileForChat = async () =>
      assert.fail("profile must not overlap stalled catalog");
    const result = await discoverCircles(
      { query: "星図", names: ["A", "B"], profileLimit: 2 },
      ctx,
      undefined,
      {
        search: () => {
          queueMicrotask(() => clocks.get(100000).abort());
          return never();
        },
        catalog: ({ query }) => {
          started.push(query);
          if (query === "星図") return screen(card);
          queueMicrotask(() => clocks.get(90000).abort());
          return late.promise;
        },
      },
    );
    assert.deepEqual(started, ["星図", "A"]);
    assert.equal(result.partial, true);
    assert.equal(result.web.status, "unavailable");
    assert.equal(result.screens[1].status, "unavailable");
    assert.equal(result.profiles.attempted, 0);
    assert.equal(result.matched, 1);
    const before = JSON.stringify(result);
    late.resolve(screen({ ...card, author: "late" }));
    await new Promise((r) => setImmediate(r));
    assert.equal(JSON.stringify(result), before);
  },
);

test("changing workspace, member or event halts follow-ups before another network request", async () => {
  for (const change of [
    { event: "C110" },
    { id: "other" },
    { me: { id: "other" } },
  ]) {
    const ctx = context();
    let calls = 0;
    const run = discoverCircles(
      { query: "星図", names: ["B"], catalogOnly: true },
      ctx,
      undefined,
      {
        catalog: async () => {
          calls++;
          Object.assign(ctx.t, change);
          return screen(card);
        },
      },
    );
    await assert.rejects(run, /切换/);
    assert.equal(calls, 1);
  }
});

test("duplicate exclusions survive desk width variants without merging case, side, day or event", async () => {
  const result = await discoverCircles(
    {
      query: "星図",
      names: ["A", "B"],
      exclude: ["禁止作者"],
      day: 2,
      marked: false,
      catalogOnly: true,
    },
    context(),
    undefined,
    {
      catalog: async ({ query }) => ({
        compact: true,
        ...screen(
          { ...card, space: "A12a" },
          { ...card, space: "a12a" },
          { ...card, space: "A12b" },
          {
            ...card,
            space: "Ａ１２ａ",
            author: query === "A" ? "禁止作者" : "",
          },
          { ...card, event: "C108" },
          { ...card, day: 1 },
          { ...card, marked: undefined },
          { ...card, marked: true },
        ),
      }),
    },
  );
  assert.equal(result.partial, true);
  assert.ok(result.screens.every((s) => s.compact && s.invalid === 1));
  assert.deepEqual(
    result.results.map((r) => r.space),
    ["a12a", "A12b"],
  );
});

test("four dense screens yield stable, non-overlapping pages and no input mutation", async () => {
  const names = ["作者1", "作者3", "作者5"];
  const args = {
    query: "星図",
    names,
    exclude: ["作者3"],
    limit: 10,
    requireTopic: true,
    day: 2,
    catalogOnly: true,
  };
  const records = Array.from({ length: 240 }, (_, i) =>
    Object.freeze({
      ...card,
      webId: String(100 + i),
      author: "作者" + i,
      description: "創作".repeat(250),
    }),
  );
  const found = [];
  let offset = 0;
  do {
    const result = await discoverCircles(
      { ...args, offset },
      context(),
      undefined,
      {
        catalog: ({ query }) => {
          const start = [args.query, ...names].indexOf(query) * 60;
          return screen(...records.slice(start, start + 60));
        },
      },
    );
    assert.equal(result.matched, 239);
    found.push(...result.results.map((r) => r.author));
    offset = result.nextOffset;
  } while (offset !== null);
  assert.equal(found.length, 239);
  assert.equal(new Set(found).size, 239);
  assert.deepEqual(found.slice(0, 2), ["作者1", "作者5"]);
  assert.ok(!found.includes("作者3"));
});

test("unavailable sources and an event without a catalog do not initiate redundant lookups", async () => {
  let calls = 0;
  const source = {
    catalog: () => {
      calls++;
    },
    search: () => {
      calls++;
    },
  };
  const ctx = context();
  ctx.capabilities = { catalog: false, webSearch: false };
  const result = await discoverCircles(
    { query: "星図", names: ["A", "B"] },
    ctx,
    undefined,
    source,
  );
  assert.equal(result.web.reason, "notConfigured");
  assert.equal(result.screens[0].reason, "notConnected");
  assert.match(result.note, /停止推荐/);
  assert.equal(result.partial, true);
  assert.equal(result.matched, 0);
  ctx.t.event = "C110";
  ctx.capabilities = { catalog: true, webSearch: true };
  const next = await discoverCircles(
    { query: "星図", catalogOnly: true },
    ctx,
    undefined,
    source,
  );
  assert.equal(next.screens[0].reason, "unsupportedEvent");
  assert.equal(next.web.status, "skipped");
  assert.equal(calls, 0);
});
