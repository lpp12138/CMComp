import test from "node:test";
import assert from "node:assert/strict";
import { menuPatch } from "../src/menuDecision.js";
import { scanMenusAI } from "../src/menuSearch.js";

const booth = {
  id: 1,
  name: "月見本舗",
  space: "ク53",
  socialUrl: "https://x.com/moon",
};
const menuUrl = "https://x.com/moon/status/123";
const images = [
  "https://pbs.twimg.com/media/menu.jpg",
  "https://pbs.twimg.com/media/book.jpg",
];
async function scan(text, photos = images, b = booth) {
  const [row] = await scanMenusAI(
    [b],
    "C109",
    { base: "https://example.org/v1", model: "example" },
    new AbortController().signal,
    async () => ({ text: "[]" }),
    async () => [{ id: b.id, candidates: [{ menuUrl, text, images: photos }] }],
    "reader",
  );
  return menuPatch(b, row.candidates);
}
test("explicit author, event, circle and AB desk auto-fill the first menu photo and repair linked posts", async () => {
  const text = "#C109お品書き ★ クｰ53ab 月見本舗";
  assert.deepEqual(await scan(text), { id: 1, menuUrl, imageUrl: images[0] });
  const linked = {
    ...booth,
    menuUrl: "https://twitter.com/moon/status/123?s=20",
  };
  assert.deepEqual(await scan(text, images, linked), {
    id: 1,
    menuUrl: linked.menuUrl,
    imageUrl: images[0],
  });
  assert.deepEqual(await scan(text, []), { id: 1, menuUrl });
  assert.equal(await scan(text, [], linked), undefined);
  for (const change of [
    { menuUrl: menuUrl + "5" },
    { imageUrl: "blob:original" },
    { space: "ク5" },
    { space: "ク52" },
    { name: "別社団" },
    { socialUrl: "https://x.com/another" },
  ])
    assert.equal(await scan(text, images, { ...booth, ...change }), undefined);
  for (const extra of [" C108", " 準備中", " 訂正"])
    assert.equal(await scan(text + extra), undefined);
});
test("linked posts are refreshed without a paid discovery or judgment for exact matches", async () => {
  const calls = [];
  const [row] = await scanMenusAI(
    [{ ...booth, menuUrl }],
    "C109",
    {
      base: "https://api.deepseek.com/v1",
      model: "deepseek-v4-pro",
      key: "fixture",
    },
    new AbortController().signal,
    async (route, data) => {
      calls.push({ route, data });
      return [
        {
          menuUrl,
          handle: "moon",
          verified: true,
          text: "C109お品書き ク-53ab 月見本舗",
          images,
        },
      ];
    },
  );
  assert.deepEqual(calls, [{ route: "menus", data: { links: [menuUrl] } }]);
  assert.equal(row.candidates[0].confident, true);
});

test("an exact search excerpt without a readable post remains display-only", async () => {
  const [row] = await scanMenusAI(
    [booth],
    "C109",
    {
      base: "https://api.deepseek.com/v1",
      model: "deepseek-v4-flash",
      key: "test",
    },
    new AbortController().signal,
    async (route) =>
      route === "menus"
        ? [
            {
              menuUrl,
              handle: "moon",
              verified: false,
              text: "C109お品書き ク-53ab 月見本舗",
              images: [],
            },
          ]
        : { text: "[1]" },
  );
  const [candidate] = row.candidates;
  assert.equal(candidate.verified, false);
  assert.equal(candidate.confident, false);
  assert.equal(
    menuPatch(booth, [{ ...candidate, confident: true }]),
    undefined,
  );
});
