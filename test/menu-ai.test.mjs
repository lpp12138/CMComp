import test from "node:test";
import assert from "node:assert/strict";
import { scanMenusAI } from "../src/menuSearch.js";
import { menuSearch } from "../agent/menuSearch.js";

const booths = [
  {
    id: 1,
    name: "花",
    space: "東A01",
    socialUrl: "https://x.com/flower",
    note: "private notes",
  },
];
const options = {
  base: "https://api.deepseek.com/v1",
  key: "fixture",
  model: "deepseek-v4-pro",
};
const signal = new AbortController().signal;
test("general web search verifies the original and the selected chat model decides, caching approved results", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push(String(url));
    if (String(url).includes("tweet-result"))
      return Response.json({
        id_str: "345",
        user: { screen_name: "flower" },
        text: "C109 お品書き",
        photos: [{ url: "https://pbs.twimg.com/media/example.jpg" }],
      });
    assert.match(JSON.parse(init.body).query, /@flower/);
    return Response.json({
      results: [{ url: "https://x.com/flower/status/345", snippet: "test" }],
    });
  });
  const run = () =>
    scanMenusAI(booths, "C109", options, signal, async (route, body) => {
      assert.doesNotMatch(JSON.stringify(body), /private notes/);
      if (route === "chat") {
        calls.push("judge");
        assert.equal(body.model, options.model);
        return { text: "[1]" };
      }
      return menuSearch(body, signal);
    });
  assert.equal((await run())[0].candidates[0].confident, true);
  await run();
  assert.equal(calls.length, 3);
  assert.equal(calls[0], "https://api.deepseek.com/v1/tools/search");
  assert.equal(calls[2], "judge");
});
test("a provider without native search judges page candidates and can veto a write", async () => {
  const rows = [
    {
      id: 1,
      status: "ready",
      candidates: [{ text: "C109 お品書き", images: [], confident: true }],
    },
  ];
  for (const base of [
    "https://relay.example/v1",
    "https://generativelanguage.googleapis.com/v1beta/openai",
  ]) {
    const result = await scanMenusAI(
      booths,
      "C109",
      { ...options, base },
      signal,
      async (route) => {
        assert.equal(route, "chat");
        return { text: "[]" };
      },
      async () => rows,
    );
    assert.equal(result[0].candidates[0].confident, false);
  }
  assert.equal(rows[0].candidates[0].confident, true);
});
test("GLM can return an external announcement for manual review without an X account", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.match(String(url), /web_search$/);
    return Response.json({
      search_result: [
        { link: "https://example.org/post/42", title: "C109 お品書き" },
      ],
    });
  });
  const [row] = await scanMenusAI(
    [{ id: 2, name: "雪" }],
    "C109",
    {
      ...options,
      base: "https://open.bigmodel.cn/api/paas/v4",
      model: "glm-4.7",
    },
    signal,
    async (route, body) =>
      route === "chat" ? { text: "[1]" } : menuSearch(body, signal),
  );
  assert.equal(row.candidates[0].menuUrl, "https://example.org/post/42");
  assert.equal(row.candidates[0].confident, false);
});
