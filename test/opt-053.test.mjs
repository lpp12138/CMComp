import test from "node:test";
import assert from "node:assert/strict";
import { socialResults } from "../agent/socialMenus.js";
import { menuSearch } from "../agent/menuSearch.js";

const x = "https://x.com/artist/status/";
const pixiv = "https://www.pixiv.net/users/1";
const art = "https://www.pixiv.net/artworks/";
const target = { day: 2, pixiv };
function response(rows) {
  const text = [
    "ACCOUNT " + pixiv,
    ...rows.map(([url, excerpt]) => "MENU " + url + " " + excerpt),
  ].join("\n");
  return {
    status: "completed",
    citations: rows.map(([url]) => url),
    output: [
      { type: "web_search_call", status: "completed" },
      { type: "message", content: [{ type: "output_text", text }] },
    ],
  };
}

test("053 duplicate excerpts retain current, detailed evidence in either order", () => {
  const best = "Ｃ１０９ ２日目 お品書き 新刊一覧";
  const rows = [
    [x + "1", "C108 お品書き"],
    [x + "1/photo/1", best],
    [x + "1", "C109 お品書き"],
    [x + "1", "C109 1日目 お品書き 新刊一覧 こちらです"],
  ];
  for (const input of [rows, rows.toReversed()]) {
    const { posts } = socialResults(response(input), target, "C109");
    assert.equal(posts.length, 1);
    assert.equal(posts[0].text, best);
    assert.equal(posts[0].verified, false);
  }
});

test("053 rank before clipping with full precision X status IDs", () => {
  const prefix = x + "200000000000000000";
  const rows = [1, 2, 3, 4, 5].map((n) => [
    prefix + n,
    (n === 5 ? "C108" : "C109") + " お品書き",
  ]);
  const { posts } = socialResults(response(rows), target, "C109");
  assert.deepEqual(posts.map((p) => p.menuUrl), [4, 3, 2].map((n) => prefix + n));
});

test("053 explore passes requested edition to rank Pixiv results", async (t) => {
  const rows = [11, 10, 9, 8].map((n) => [
    art + n,
    (n === 8 ? "C109" : "C108") + " お品書き",
  ]);
  t.mock.method(globalThis, "fetch", async () => Response.json(response(rows)));
  const { posts } = await menuSearch({
    event: "C109",
    base: "https://api.x.ai/v1",
    model: "grok-4.7",
    target,
  });
  assert.equal(posts[0].menuUrl, art + 8);
});
