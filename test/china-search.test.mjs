import { test } from "node:test";
import assert from "node:assert/strict";
import { chinaProvider, chinaSearch } from "../agent/chinaSearch.js";

const args = { query: "C109 新刊", key: "example", model: "qwen3.7-plus" };
const url = "https://example.org/books";
for (const [origin, engine] of [
  ["https://open.bigmodel.cn", "search_pro"],
  ["https://api.z.ai", "search-prime"],
]) {
  test(origin + " uses its own standalone GLM search", async (t) => {
    const signal = new AbortController().signal;
    t.mock.method(globalThis, "fetch", async (endpoint, options) => {
      assert.equal(endpoint, origin + "/api/paas/v4/web_search");
      assert.equal(options.signal, signal);
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.Authorization, "Bearer example");
      assert.deepEqual(JSON.parse(options.body), {
        search_engine: engine,
        search_query: args.query,
        ...(engine === "search_pro" && { count: 6 }),
      });
      return Response.json({
        search_result: [{ title: "Books", link: url, content: "New" }],
      });
    });
    assert.deepEqual(
      await chinaSearch(
        chinaProvider(origin),
        { ...args, base: origin + "/api/paas/v4" },
        signal,
      ),
      [{ title: "Books", url, snippet: "New" }],
    );
  });
}

for (const [origin, model, strategy, kind] of [
  ["https://dashscope.aliyuncs.com", "qwen-plus", "turbo", "text"],
  [
    "https://ws-test.cn-beijing.maas.aliyuncs.com",
    "qwen3.5-plus",
    "turbo",
    "multimodal",
  ],
  [
    "https://dashscope-intl.aliyuncs.com",
    "qwen3.7-plus",
    "agent",
    "multimodal",
  ],
  [
    "https://ws-test.ap-southeast-1.maas.aliyuncs.com",
    "qwen3.7-plus",
    "agent",
    "multimodal",
  ],
]) {
  test(
    origin + " extracts streamed DashScope sources without generated text",
    async (t) => {
      t.mock.method(globalThis, "fetch", async (endpoint, options) => {
        assert.equal(
          endpoint,
          origin + "/api/v1/services/aigc/" + kind + "-generation/generation",
        );
        assert.equal(options.headers["X-DashScope-SSE"], "enable");
        const body = JSON.parse(options.body);
        assert.equal(body.model, model);
        assert.equal(body.input.messages[0].role, "user");
        assert.deepEqual(
          body.input.messages[0].content,
          kind === "text" ? args.query : [{ text: args.query }],
        );
        assert.equal(body.parameters.enable_search, true);
        assert.deepEqual(body.parameters.search_options, {
          search_strategy: strategy,
          enable_source: true,
          ...(strategy === "turbo" && { forced_search: true }),
        });
        const payload = {
          output: {
            choices: [{ message: { content: "AI guess" } }],
            search_info: {
              search_results: [
                { title: "新刊", url },
                null,
                { title: "旧刊", url: url + "/old", snippet: "2023" },
              ],
            },
          },
        };
        const bytes = new TextEncoder().encode(
          'event:result\r\ndata: {"output":{}}\r\n\r\ndata:' +
            JSON.stringify(payload) +
            "\n\n",
        );
        return new Response(
          new ReadableStream({
            start(controller) {
              for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
              controller.close();
            },
          }),
        );
      });
      assert.deepEqual(
        await chinaSearch(chinaProvider(origin), {
          ...args,
          base: origin + "/compatible-mode/v1",
          model,
        }),
        [
          { title: "新刊", url, snippet: "" },
          { title: "旧刊", url: url + "/old", snippet: "2023" },
        ],
      );
    },
  );
}

test("unrecognized and mismatched hosts are never contacted", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", () =>
    assert.fail("unexpected request"),
  );
  for (const base of [
    "https://open.bigmodel.cn.example.org",
    "http://api.z.ai",
    "https://dashscope.aliyuncs.com.example.org",
  ]) {
    assert.equal(chinaProvider(base), undefined);
    await assert.rejects(chinaSearch("qwen", { ...args, base }));
  }
  await assert.rejects(
    chinaSearch("glm", { ...args, base: "https://dashscope.aliyuncs.com" }),
  );
  assert.equal(fetchMock.mock.callCount(), 0);
});
test("empty results differ from unsupported searches and HTTP failures", async (t) => {
  const responses = [
    Response.json({ output: { search_info: { search_results: [] } } }),
    Response.json({ output: { choices: [] } }),
    new Response('data: {"code":"InvalidParameter"}\n\n'),
    new Response(null, { status: 429 }),
  ];
  t.mock.method(globalThis, "fetch", async () => responses.shift());
  const search = () =>
    chinaSearch("qwen", { ...args, base: "https://dashscope.aliyuncs.com" });
  assert.deepEqual(await search(), []);
  await assert.rejects(search(), /来源/);
  await assert.rejects(search(), /API error/);
  await assert.rejects(search(), /429/);
});
