import { test } from "node:test";
import assert from "node:assert/strict";
import { precacheDirectory } from "../src/precacheDirectory.js";
import { catalogSearchUrl } from "../src/directoryUrl.js";

const options = { day: "1", query: "Book", area: "e7", block: "A" };
const url = catalogSearchUrl(options.query, 1, options);
const row = (webId) => ({
  webId,
  name: "Book " + webId,
  space: "A01a",
  day: 1,
});
const first = {
  url,
  status: "ready",
  rows: [row("1")],
  more: true,
  pageSize: 2,
};

test("prefetch advances in raw batches and commits unique rows before next", async () => {
  const saved = [];
  const count = await precacheDirectory({
    ...options,
    request: async (route, input) => {
      assert.equal(route, "webcatalog");
      assert.equal(input.directory, true);
      assert.equal(input.directoryUrl, url);
      assert.equal(input.day, 1);
      assert.equal(input.query, "Book");
      assert.deepEqual(input.directoryFilters, { area: "e7", block: "A" });
      assert.deepEqual(saved, [["1"], ["2"]].slice(0, input.offset / 2));
      if (input.action === "search") return first;
      assert.equal(input.action, "next");
      if (input.offset === 2) return { ...first, rows: [row("1"), row("2")] };
      assert.equal(input.offset, 4);
      return { ...first, rows: [row("2"), row("3")], more: false };
    },
    onPage: async (rows) => {
      await Promise.resolve();
      saved.push(rows.map((r) => r.webId));
    },
  });
  assert.equal(count, 3);
  assert.deepEqual(saved, [["1"], ["2"], ["3"]]);
});

test("a missing card can be recovered from a later overlapping batch", async () => {
  const saved = [];
  const count = await precacheDirectory({
    ...options,
    request: async (_, { offset }) =>
      offset
        ? { ...first, rows: [row("2"), row("3")], more: false }
        : { ...first, visibleIds: ["1", "2"] },
    onPage: (rows) => saved.push(rows.map((r) => r.webId)),
  });
  assert.equal(count, 3);
  assert.deepEqual(saved, [["1"], ["2", "3"]]);
});

test("wrong scope, stale pages, missing cards and throttling never complete", async () => {
  for (const [patch, reason] of [
    [{ status: "login" }, /请连接/],
    [
      { status: "limited", retryAfter: 20 },
      { status: 429, retryAfter: 20 },
    ],
    [{ status: "idle" }, /未完成/],
    [{ more: undefined }, /未完成/],
    [{ visibleIds: ["1", "2"] }, /未完成/],
    [{ url: catalogSearchUrl("Book", 2, options) }, /其他页面/],
    [
      { url: catalogSearchUrl("Book", 1, { ...options, block: "a" }) },
      /其他页面/,
    ],
    [{ rows: [{ ...row("2"), day: 2 }] }, /其他页面/],
    [{ rows: [{ ...row("2"), space: "a01a" }] }, /其他页面/],
    [{ restarted: true }, /下一页/],
    [{}, /下一页/],
  ]) {
    let pages = 0;
    await assert.rejects(
      precacheDirectory({
        ...options,
        request: async (_, { offset }) =>
          offset ? { ...first, ...patch } : first,
        onPage: () => pages++,
      }),
      reason,
    );
    assert.equal(pages, 1);
  }
});

test("stopping a prefetch prevents late writes and further requests", async () => {
  for (const stopInReader of [true, false]) {
    const ctrl = new AbortController();
    let calls = 0,
      writes = 0;
    await assert.rejects(
      precacheDirectory({
        ...options,
        signal: ctrl.signal,
        request: async (_, input, signal) => {
          assert.equal(signal, ctrl.signal);
          calls++;
          if (stopInReader) ctrl.abort();
          return first;
        },
        onPage: () => {
          writes++;
          ctrl.abort();
        },
      }),
      { name: "AbortError" },
    );
    assert.equal(calls, 1);
    assert.equal(writes, stopInReader ? 0 : 1);
  }
});

test("an unfiltered empty search makes no writes and storage failures stop paging", async () => {
  const count = await precacheDirectory({
    request: async (_, input) => {
      assert.equal(
        input.directoryUrl,
        "https://webcatalog.circle.ms/circle/list",
      );
      return {
        url: input.directoryUrl,
        status: "empty",
        rows: [],
        more: false,
      };
    },
    onPage: () => assert.fail("empty page"),
  });
  assert.equal(count, 0);
  let calls = 0;
  await assert.rejects(
    precacheDirectory({
      ...options,
      request: async () => {
        calls++;
        return first;
      },
      onPage: async () => {
        throw new DOMException("full", "QuotaExceededError");
      },
    }),
    { name: "QuotaExceededError" },
  );
  assert.equal(calls, 1);
});

test("whole halls use bounded day lists and respect rate limits between days", async () => {
  const days = [],
    committed = [];
  const run = (limit) =>
    precacheDirectory({
      area: "e7",
      request: async (_, input) => {
        assert.equal(input.precacheCuts, true);
        assert.equal(input.offset, 0);
        assert.equal(
          input.directoryUrl,
          catalogSearchUrl("", input.day, { area: "e7" }),
        );
        days.push(input.day);
        if (input.day === limit) return { status: "limited", retryAfter: 45 };
        return {
          status: "ready",
          more: false,
          url: input.directoryUrl,
          rows: [{ ...row(String(input.day)), day: input.day }],
        };
      },
      onPage: async ([b]) => committed.push(b.day),
    });
  await assert.rejects(run(2), { status: 429, retryAfter: 45 });
  assert.deepEqual(days, [1, 2]);
  assert.deepEqual(committed, [1]);
  days.length = committed.length = 0;
  assert.equal(await run(), 3);
  assert.deepEqual(days, [1, 2, 3]);
  assert.deepEqual(committed, days);
});
