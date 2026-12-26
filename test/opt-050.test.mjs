import assert from "node:assert/strict";
import test from "node:test";
import { searchWeb } from "../agent/webSearch.js";

async function search(t, query, hits) {
  const results = hits.map((hit, i) => ({
    url: "https://example.org/" + i,
    ...hit,
  }));
  t.mock.method(globalThis, "fetch", async () => Response.json({ results }));
  return (
    await searchWeb({ base: "https://ollama.com", key: "test", query })
  ).results.map((hit) => hit.snippet);
}

test("prefer query matches in later fields and chunks without joining evidence", async (t) => {
  const text = "花 C109 頒布物一覧 東A01a";
  assert.deepEqual(
    await search(t, 'site:x.com "花" c109 お品書き', [
      { snippet: "C109 花 Menu Home", summary: text },
      {
        snippet: "Home",
        content: "C109",
        chunks: [{ text: "Login" }, null, { text }],
      },
      { chunks: [{ text: " " }, { text }] },
    ]),
    [text, text, text],
  );
});

test("clip around later query matches, even after unrelated navigation", async (t) => {
  const pad = "🌸".repeat(450);
  const [snippet] = await search(t, "C109 Atelier", [
    { content: "C109 home" + pad + "ATELIER C109 新刊" + pad },
  ]);
  assert.match(snippet, /ATELIER C109 新刊/);
  assert.equal(snippet.length, 450);
  assert.ok(snippet.isWellFormed());
});

test("keep field order on ties and malformed or unrelated chunks", async (t) => {
  assert.deepEqual(
    await search(t, "花", [
      { snippet: " 花 初版 ", content: "花 増刷" },
      { snippet: " home ", chunks: {} },
      { summary: " First ", chunks: [{ text: "Second" }] },
    ]),
    ["花 初版", "home", "First"],
  );
});

test("keep menu evidence at the end of long titles and page bodies", async (t) => {
  const pad = "top ".repeat(200);
  const results = ["ＭＥＮＵ", "頒布物一覧"].map((term, i) => ({
    url: "https://example.org/" + i,
    title: pad + term,
    content: "C109 花 " + pad + term,
  }));
  t.mock.method(globalThis, "fetch", async () => Response.json({ results }));
  const response = await searchWeb({
    base: "https://ollama.com",
    key: "test",
    query: "C109 花 お品書き",
  });
  for (const [i, hit] of response.results.entries()) {
    assert.equal(hit.title, results[i].title.slice(-250));
    assert.equal(hit.snippet, results[i].content.slice(-450));
  }
  assert.equal(response.results.length, 2);
});
