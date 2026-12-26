import { test } from "node:test";
import assert from "node:assert/strict";
import {
  searchWeb,
  searchProvider,
  supportsWebSearch,
} from "../agent/webSearch.js";

test("identify official origins while relay choice stays explicit", () => {
  for (const [base, id] of Object.entries({
    "api.x.ai": "xai",
    "api.openai.com": "openai",
    "open.bigmodel.cn": "glm",
    "dashscope-intl.aliyuncs.com": "qwen",
    "api.anthropic.com": "anthropic",
    "generativelanguage.googleapis.com": "gemini",
  })) {
    assert.equal(searchProvider({ base: "https://" + base + "/v1" }), id);
  }
  const relay = {
    base: "https://relay.example/v1",
    model: "grok",
    key: "fixture",
  };
  assert.equal(supportsWebSearch(relay), false);
  assert.equal(supportsWebSearch({ ...relay, searchMode: "xai" }), true);
  assert.equal(
    supportsWebSearch({
      ...relay,
      base: "https://api.x.ai/v1",
      searchMode: "off",
    }),
    false,
  );
});
for (const [host, path] of [
  ["openrouter.ai", "/api/v1/chat/completions"],
  ["api.perplexity.ai", "/search"],
  ["api.moonshot.ai", "/v1/tools/search_pro"],
]) {
  test(
    host + " uses provider search without forwarding the conversation",
    async (t) => {
      const hit = { title: "A", url: "https://example.org", snippet: "B" };
      t.mock.method(globalThis, "fetch", async (url, init) => {
        assert.equal(url, "https://" + host + path);
        assert.doesNotMatch(init.body, /private-note/);
        assert.match(init.body, /C109/);
        return Response.json(
          host === "openrouter.ai"
            ? {
                choices: [
                  { message: { annotations: [{ url_citation: hit }] } },
                ],
              }
            : host === "api.moonshot.ai"
              ? { search_results: [hit] }
              : { results: [hit] },
        );
      });
      const out = await searchWeb({
        base: "https://" + host,
        model: "model",
        key: "key",
        query: "C109",
        messages: ["private-note"],
      });
      assert.deepEqual(out.results, [hit]);
    },
  );
}

test("Ollama repairs a stale Responses setting, but keeps independent and disabled modes", () => {
  const base = "https://ollama.com/v1";
  assert.equal(searchProvider({ base, searchMode: "openai" }), "ollama");
  assert.equal(searchProvider({ base, searchMode: "off" }), undefined);
  assert.equal(searchProvider({ base, searchMode: "exa" }), "exa");
  assert.equal(
    supportsWebSearch({ base: "http://localhost:9999/v1", searchMode: "exa" }),
    true,
  );
});

test("keyless Exa parses MCP JSON or SSE and receives only the public query", async (t) => {
  let n = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://mcp.exa.ai/mcp");
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    assert.doesNotMatch(JSON.stringify(init), /secret|my note|private-model/);
    assert.deepEqual(JSON.parse(init.body).params, {
      name: "web_search_exa",
      arguments: { query: "Vite", numResults: 6 },
    });
    const text =
      "Title: Docs\nURL: https://vite.dev/guide/\nPublished: N/A\nAuthor: N/A\nHighlights:\nBuild\n\nTitle: Other\nURL: https://example.org/\nText: Other result";
    const msg = JSON.stringify({
      id: 1,
      jsonrpc: "2.0",
      result: { content: [{ type: "text", text }] },
    });
    n++;
    if (n === 3)
      return Response.json({
        id: 1,
        result: {
          isError: true,
          content: [{ type: "text", text: "rate limit" }],
        },
      });
    return n === 1
      ? new Response("event: message\r\ndata: " + msg + "\r\n\r\n", {
          headers: { "content-type": "text/event-stream" },
        })
      : new Response(msg);
  });
  const search = () =>
    searchWeb({
      base: "https://ollama.com/v1",
      model: "private-model",
      key: "secret",
      messages: ["my note"],
      searchMode: "exa",
      query: "Vite",
    });
  for (let i = 0; i < 2; i++)
    assert.deepEqual(
      (await search()).results.map((r) => r.snippet),
      ["Build", "Other result"],
    );
  await assert.rejects(search(), /Exa/);
});
