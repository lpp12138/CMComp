import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { personalApi } from "../src/personal.js";
import { preferenceCuts, preferenceNames } from "../src/preferenceCuts.js";

const booth = (id, patch = {}) => ({
  id,
  name: "サークル" + id,
  day: 1,
  hall: "东1",
  space: "ケ54a",
  marked: true,
  color: 1,
  thumbnailUrl: "blob:" + id,
  ...patch,
});
const context = (booths) => ({ t: { id: "personal", event: "C109", booths } });
test("name-only sampling never reads photos, never fetches and deduplicates the original text", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () =>
    assert.fail("unexpected fetch"),
  );
  const rows = [
    booth("a", { name: "  ＡBC ", webId: "123" }),
    booth("b", { name: "ABC", day: 2 }),
    booth("c", { name: "星色", day: 2, color: 3 }),
    booth("d", { name: "除外", marked: false }),
    booth("e", { name: "企業", corporate: true }),
  ];
  const order = (await preferenceCuts(context(rows))).images.map((b) =>
    b.name.trim(),
  );
  for (const b of rows) {
    for (const field of [
      "imageUrl",
      "thumbnailUrl",
      "secondThumbnailUrl",
      "menuUrl",
    ])
      Object.defineProperty(b, field, {
        get() {
          assert.fail("should not access " + field);
        },
      });
  }
  assert.deepEqual(preferenceNames(rows), [order[0], order[2]]);
  assert.deepEqual(preferenceNames(rows, { day: 2, color: 3 }), ["星色"]);
  assert.equal(fetch.mock.calls.length, 0);
});

test("reads only starred circle cuts, preserves each side and filters by day and color", async () => {
  const ctx = context([
    booth("ab", {
      space: "ケ54ab",
      secondThumbnailUrl: "blob:right",
      imageUrl: "blob:menu",
    }),
    booth("company", { corporate: true }),
    booth("neighbor", { marked: false }),
    booth("other", { day: 2, color: 2 }),
    booth("menuOnly", { thumbnailUrl: undefined, imageUrl: "blob:photo" }),
    booth("duplicate", {
      thumbnailUrl: "blob:linkedMenu",
      imageUrl: "blob:linkedMenu",
    }),
  ]);
  const result = await preferenceCuts(ctx, { day: 1, color: 1 });
  assert.equal(result.total, 3);
  assert.equal(result.missing, 2);
  assert.equal(result.nextOffset, null);
  assert.deepEqual(
    result.images.map(({ src, side }) => [src, side]),
    [
      ["blob:ab", "thumbnailUrl"],
      ["blob:right", "secondThumbnailUrl"],
    ],
  );
  assert.deepEqual(
    (await preferenceCuts(ctx, { day: 2 })).images.map((r) => r.id),
    ["other"],
  );
  assert.equal((await preferenceCuts(ctx, { color: 3 })).total, 0);
});

test("paginates without repeating circles and samples multiple days and colors", async () => {
  const rows = Array.from({ length: 28 }, (_, i) =>
    booth(String(i), { day: i < 26 ? 1 : 2, color: i < 25 ? 1 : 2 }),
  );
  const ctx = context(rows);
  const first = await preferenceCuts(ctx);
  assert.equal(first.nextOffset, 12);
  assert.equal(first.images.length, 12);
  assert.ok(first.images.some((b) => b.day === 2));
  assert.ok(first.images.some((b) => b.id === "25"));
  ctx.t.booths.reverse();
  const second = await preferenceCuts(ctx, { offset: first.nextOffset });
  assert.equal(second.nextOffset, 24);
  const last = await preferenceCuts(ctx, { offset: second.nextOffset });
  assert.equal(last.nextOffset, null);
  assert.equal(last.images.length, 4);
  assert.equal(
    new Set(
      [...first.images, ...second.images, ...last.images].map((r) => r.id),
    ).size,
    28,
  );
});

test("backfills only sampled stars in three blocks, without changing stars, notes or uploaded menus", async (t) => {
  const rows = ["ケ54a", "ケ55a", "コ07a", "ク01a", "キ01a"].map(
    (space, i) => ({
      name: "社団" + i,
      space,
      day: 1,
      webId: String(101 + i),
      favoriteColor: 4,
      circleNote: "保留",
    }),
  );
  await personalApi("webcatalog", "POST", { rows });
  const old = (await personalApi("team")).booths[0];
  await personalApi(
    "booths/" + old.id + "/image",
    "POST",
    new Blob(["uploaded"], { type: "image/png" }),
  );
  const team = await personalApi("team");
  const calls = [];
  const image = "data:image/png;base64,YQ==";
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    const data = JSON.parse(body);
    assert.equal(data.action, "mapCuts");
    calls.push(data);
    return Response.json({
      status: "ready",
      rows: [
        ...rows,
        { webId: "999", name: "邻居", space: "ケ54b", day: 1 },
      ].map((b) => ({
        ...b,
        images: [image],
        favoriteColor: 0,
        circleNote: "官网备注",
        imageUrl: "https://example.org/menu",
      })),
    });
  });
  let loads = 0;
  const result = await preferenceCuts({
    t: team,
    isLocal: true,
    capabilities: { catalog: true },
    api: personalApi,
    load: async () => loads++,
  });
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0].spaces.sort(), ["ケ54", "ケ55"]);
  assert.equal(loads, 1);
  assert.equal(result.total, 5);
  assert.equal(result.missing, 1);
  assert.equal(result.images.length, 4);
  const state = await personalApi("team");
  assert.equal(state.booths.length, 5);
  assert.ok(
    state.booths.every(
      (b) => b.marked && b.color === 4 && b.circleNote === "保留",
    ),
  );
  assert.equal(state.booths[0].imageUrl, team.booths[0].imageUrl);
  assert.ok(result.images.every((i) => i.src !== team.booths[0].imageUrl));
});

test("rate limiting stops further reads, and cancellation prevents any later writes", async (t) => {
  const ctx = context([
    booth("1", { space: "ケ31a", sourceId: "C109:1", thumbnailUrl: "" }),
    booth("2", { space: "ア33a", webId: "22", thumbnailUrl: "" }),
    booth("3", { space: "ク44a", thumbnailUrl: "" }),
    booth("4"),
  ]);
  ctx.capabilities = { catalog: true };
  ctx.isLocal = true;
  ctx.api = async (path) => {
    assert.equal(path, "team");
    return ctx.t;
  };
  const ctrl = new AbortController();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    if (calls === 1)
      return Response.json(
        { error: "Circle.ms 已限流，请在 30 秒后重试" },
        { status: 429 },
      );
    ctrl.abort();
    return Response.json({ status: "ready", rows: [] });
  });
  const limited = await preferenceCuts(ctx);
  assert.equal(calls, 1);
  assert.equal(limited.missing, 3);
  assert.equal(limited.images[0].id, "4");
  await assert.rejects(preferenceCuts(ctx, {}, ctrl.signal), {
    name: "AbortError",
  });
  await assert.rejects(preferenceCuts(ctx, {}, ctrl.signal), {
    name: "AbortError",
  });
  assert.equal(calls, 2);
});

test("uses available cuts if the official page and local refresh are unavailable", async (t) => {
  const ctx = context([
    booth("cached"),
    booth("missing", { webId: "99", space: "ケ22a", thumbnailUrl: "" }),
  ]);
  const call = t.mock.method(globalThis, "fetch", async () => {
    throw Error("Offline");
  });
  const offline = async () => {
    throw Error("Offline");
  };
  const result = await preferenceCuts({
    ...ctx,
    isLocal: true,
    capabilities: { catalog: true },
    api: offline,
    load: offline,
  });
  assert.equal(call.mock.calls.length, 1);
  assert.equal(result.missing, 1);
  assert.deepEqual(
    result.images.map((row) => row.id),
    ["cached"],
  );
});
