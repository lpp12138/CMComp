import test from "node:test";
import assert from "node:assert/strict";
import { socialResults } from "../agent/socialMenus.js";
import { scanMenusAI } from "../src/menuSearch.js";
import { menuSearch } from "../agent/menuSearch.js";
import { menuPatch } from "../src/menuDecision.js";
const account = "https://x.com/author";
const post = account + "/status/123";
const pixiv = "https://www.pixiv.net/users/456";
const artwork = "https://www.pixiv.net/artworks/987";
const answer = (text, urls = []) => ({
  status: "completed",
  output: [
    { type: "custom_tool_call", name: "x_user_search", status: "completed" },
    {
      type: "message",
      content: [
        {
          type: "output_text",
          text,
          annotations: urls.map((url) => ({ type: "url_citation", url })),
        },
      ],
    },
  ],
});
const b = {
  name: "Snow",
  author: "雪",
  id: 1,
  day: 2,
  hall: "东1",
  space: "ヤ01",
  note: "private",
  socialUrls: [
    "https://pixiv.net/member.php?id=456&private=true",
    "https://x.com/author?private=true",
  ],
};
const scan = (booths, request) =>
  scanMenusAI(
    booths,
    "C109",
    { key: "fixture", model: "grok-4.7", base: "https://api.x.ai/v1" },
    undefined,
    request,
    undefined,
    "explore",
  );
test("agent chooses tools without a fixed query, previews cited Pixiv works and strips private fields", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const body = JSON.parse(init.body);
    assert.deepEqual(body.tools, [
      { type: "x_search" },
      { type: "web_search" },
    ]);
    assert.ok(body.max_turns > 1);
    assert.deepEqual(JSON.parse(body.input), {
      event: "C109",
      name: b.name,
      author: b.author,
      day: 2,
      hall: b.hall,
      space: b.space,
      x: account,
      pixiv,
    });
    return Response.json(
      answer("ACCOUNT " + pixiv + "\nMENU " + artwork + " C109 お品書き", [
        artwork,
      ]),
    );
  });
  const [row] = await scan([b], (route, data) => menuSearch(data));
  assert.equal(row.candidates[0].menuUrl, artwork);
  assert.equal(row.candidates[0].verified, false);
  assert.equal(menuPatch(b, row.candidates), undefined);
  await assert.rejects(
    scan([b, b], () => assert.fail()),
    /一个社团/,
  );
});
test("only explicit menu links count, original author and cited ID must agree", () => {
  const reply = (url) =>
    answer(
      "ACCOUNT " + account + " " + post + "\nMENU " + post + " C109 お品書き",
      [url],
    );
  assert.deepEqual(
    socialResults(reply(post), {}).posts.map((p) => p.menuUrl),
    [post],
  );
  for (const url of [
    account + "/status/124",
    "https://x.com/other/status/123",
    "https://fake.example/status/123",
  ])
    assert.throws(() => socialResults(reply(url), {}), /未完成/);
  const r = socialResults(
    answer(
      "ACCOUNT " + account + " " + post + "\nACCOUNT https://x.com/fake\nNONE",
      [post],
    ),
    {},
  );
  assert.deepEqual(r, { accounts: [account], posts: [] });
  assert.throws(
    () => socialResults({ ...answer("NONE"), status: "incomplete" }, {}),
    /未完成/,
  );
});
