import assert from "node:assert/strict";
import test from "node:test";
import { savedTool } from "../agent/mcpSaved.js";
import { valid } from "../agent/tools.js";
import { listSavedMenus } from "../src/mcpSaved.js";

const post = "https://x.com/circle/status/12345";
const image = "https://pbs.twimg.com/media/post.jpg?format=jpg&name=large";
const ctx = {
  isLocal: true,
  t: {
    event: "C109",
    items: [],
    booths: [
      {
        id: "post",
        day: 1,
        marked: true,
        color: 2,
        menuUrl: post,
        priority: 1,
      },
      {
        id: "art",
        day: 1,
        marked: true,
        color: 2,
        imageUrl: image,
        socialUrl: "https://twitter.com/circle",
        socialUrls: [
          "https://x.com/Circle",
          "https://bsky.app/profile/circle.example",
        ],
      },
      {
        id: "none",
        day: 1,
        marked: true,
        color: 2,
        socialUrl: "https://example.com/creator",
      },
      { id: "upload", day: 2, imageUrl: "blob:http://localhost/secret" },
      { id: "passive", catalog: true, menuUrl: post },
    ],
  },
};
const read = (args) => listSavedMenus(args, ctx);
const keys = (args) => read(args).results.map((b) => b.id);

test("saved menus page intentional library entries only, with strict intersecting filters", () => {
  assert.deepEqual(keys({}), ["post", "art", "upload"]);
  assert.deepEqual(keys({ missing: true }), ["post", "none"]);
  assert.deepEqual(keys({ missing: false }), ["art", "upload"]);
  assert.deepEqual(keys({ missing: true, hasMenu: true }), ["post"]);
  assert.deepEqual(keys({ missing: false, hasMenu: false }), []);
  assert.deepEqual(
    keys({ day: 1, color: 2, marked: true, priority: 0, missing: true }),
    ["none"],
  );
  assert.deepEqual(keys({ day: 2, marked: false }), ["upload"]);
  assert.deepEqual(keys({ day: 1, color: 3 }), []);
  assert.deepEqual(keys({ hasMenu: false }), ["none"]);
  const page = read({ limit: 2 });
  assert.equal(page.event, "C109");
  assert.equal(page.total, 3);
  assert.equal(page.nextOffset, 2);
  assert.equal(page.results[0].menuUrl, post);
  assert.equal(page.results[1].imageUrl, image);
  assert.deepEqual(page.results[1].socialUrls, [
    "https://twitter.com/circle",
    "https://bsky.app/profile/circle.example",
  ]);
  assert.equal(read({ offset: page.nextOffset }).nextOffset, null);
  assert.equal(listSavedMenus({}, { ...ctx, isLocal: false }).total, 4);
});

test("explicit IDs retain caller order, unknown IDs do not expand scope", () => {
  const args = {
    ids: ["none", "post", "none", "passive", "bad", "upload"],
    day: 1,
  };
  assert.deepEqual(keys(args), ["none", "post"]);
  assert.deepEqual(read(args).unknownIds, ["passive", "bad"]);
  assert.deepEqual(keys({ ids: ["bad"] }), []);
  assert.deepEqual(keys({ ids: [] }), []);
  assert.equal(
    read(args).results[0].socialUrls[0],
    "https://example.com/creator",
  );
});

test("saved menus never disclose local addresses, personal fields or private URL tokens", () => {
  const links = [
    "blob:http://localhost/secret",
    "/media/secret",
    "https://team.example/media/secret",
    "http://[::1]/secret",
    "https://localhost./secret",
    "http://127.1/secret",
    "https://192.168.1.1/secret",
    "http://work.local/secret",
    "https://host.lan/secret",
    "https://example.com/secret?token=signed",
    "https://secret@example.com/x",
    "file:///secret",
    "data:image/svg+xml,secret",
    "https://example.com/api/secret",
  ];
  const booths = links.map((url, i) => ({
    id: String(i),
    name: "name",
    menuUrl: url,
    imageUrl: url,
    socialUrls: links,
    circleUrl: url,
    note: "secret",
    circleNote: "secret",
    rawRow: ["secret"],
    description: "secret",
  }));
  booths.push({
    id: "photo",
    photoId: "secret",
    imageUrl: "https://example.com/secret",
  });
  const response = listSavedMenus(
    { limit: 30 },
    { isLocal: true, t: { ...ctx.t, booths } },
  );
  assert.equal(response.results.length, booths.length);
  assert.ok(
    response.results.every(
      (b) =>
        b.hasMenu &&
        b.hasImage &&
        !b.imageUrl &&
        !b.menuUrl &&
        !b.circleUrl &&
        !b.socialUrls.length,
    ),
  );
  assert.doesNotMatch(JSON.stringify(response), /secret/);
});

test("large UTF-8 rows resume below the bridge reply limit", () => {
  const booths = Array.from({ length: 30 }, (_, i) => ({
    id: String(i),
    name: "名".repeat(3900),
    menuUrl: post,
  }));
  const context = { ...ctx, t: { ...ctx.t, booths } };
  const first = listSavedMenus({ limit: 30 }, context);
  assert.ok(Buffer.byteLength(JSON.stringify(first)) < 256 * 1024);
  assert.equal(first.nextOffset, first.results.length);
  const second = listSavedMenus(
    { limit: 30, offset: first.nextOffset },
    context,
  );
  assert.deepEqual(
    [...first.results, ...second.results].map((b) => b.id),
    booths.map((b) => b.id),
  );
});

test("saved menu schema rejects writes and malformed or oversized selections", () => {
  assert.equal(savedTool.annotations.readOnlyHint, true);
  assert.equal(savedTool.annotations.openWorldHint, false);
  for (const args of [
    { ids: [] },
    { ids: Array(101).fill("x") },
    { ids: [" "] },
    { apply: true },
    { missing: "false" },
    { offset: -1 },
    { limit: 31 },
  ])
    assert.equal(valid(args, savedTool.inputSchema), false);
  assert.equal(
    valid({ day: 3, ids: ["a"], missing: false }, savedTool.inputSchema),
    true,
  );
  assert.throws(() => listSavedMenus({}, ctx, AbortSignal.abort()), {
    name: "AbortError",
  });
});
