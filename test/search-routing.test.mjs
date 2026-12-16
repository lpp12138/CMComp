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
