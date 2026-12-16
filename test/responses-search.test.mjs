import assert from "node:assert/strict";
import test from "node:test";
import { responsesSearch } from "../agent/responsesSearch.js";

const options = { model: "test-model", key: "fixture", query: "雪の本" };
const reply = (text, annotations) =>
  Response.json({
    output: [
      {
        type: "message",
        content: [{ type: "output_text", text, annotations }],
      },
    ],
  });
test("Grok asks for both web and X, preserving the selected gateway and Unicode citation offsets", async (t) => {
  const signal = new AbortController().signal;
  const x = "https://x.com/example/status/1";
  const web = "https://example.org/book";
  const first = "🌸 A C109 東A01a ";
  const link = "[[1]](" + x + ")";
  const second = " B C108 ";
  const link2 = "[[2]](" + web + ")";
  const line = first + link + second + link2;
  const len = (s) => Array.from(s).length;
  t.mock.method(globalThis, "fetch", async (url, request) => {
    assert.equal(
      String(url),
      "https://proxy.example/custom/v1/responses?region=eu",
    );
    assert.equal(request.signal, signal);
    const body = JSON.parse(request.body);
    assert.equal(body.model, options.model);
    assert.equal(body.input, options.query);
    assert.deepEqual(body.tools, [
      { type: "web_search" },
      { type: "x_search" },
    ]);
    assert.equal(body.max_turns, 2);
    assert.equal(request.headers.Authorization, "Bearer fixture");
    return reply(line, [
      {
        type: "url_citation",
        url: web,
        start_index: len(first + link + second),
        end_index: len(line),
      },
      {
        type: "url_citation",
        url: x,
        start_index: len(first),
        end_index: len(first + link),
      },
    ]);
  });
  const hits = await responsesSearch(
    "xai",
    {
      ...options,
      base: "https://proxy.example/custom/v1/chat/completions/?region=eu",
    },
    signal,
  );
  assert.deepEqual(
    hits.map(({ url, snippet }) => [url, snippet]),
    [
      [x, first.trim()],
      [web, second.trim()],
    ],
  );
});

test("OpenAI sends a bounded search and never assigns model prose to a non-positional citation", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, request) => {
    assert.equal(String(url), "https://api.openai.com/v1/responses");
    const body = JSON.parse(request.body);
    assert.deepEqual(body.tools, [{ type: "web_search" }]);
    assert.equal(body.max_tool_calls, 2);
    return reply("Intro\nBook A\nBook B", [
      {
        type: "url_citation",
        url: "https://example.org/a",
        title: "A",
        start_index: 6,
        end_index: 12,
      },
      { type: "url_citation", url: "https://example.org/b", title: "B" },
      { type: "url_citation", url: "javascript:void(0)" },
      { type: "url_citation", url: "https://example.org/a" },
    ]);
  });
  for (const base of [
    "https://api.openai.com/v1",
    "https://api.openai.com/v1/responses/",
  ]) {
    assert.deepEqual(await responsesSearch("openai", { ...options, base }), [
      { url: "https://example.org/a", title: "A", snippet: "Book A" },
      { url: "https://example.org/b", title: "B", snippet: "" },
    ]);
  }
});

test("Grok distinguishes empty searches from ignored tools and transport failures", async (t) => {
  const responses = [
    Response.json({
      output: [{ type: "web_search_call", status: "completed" }],
    }),
    reply("guess", []),
    new Response(null, { status: 429 }),
  ];
  t.mock.method(globalThis, "fetch", async () => responses.shift());
  const run = () =>
    responsesSearch("xai", { ...options, base: "https://api.x.ai/v1" });
  assert.deepEqual(await run(), []);
  await assert.rejects(run(), /不可用/);
  await assert.rejects(run(), /429/);
});

test("interactive Grok reduces effort only on supported first-party models and keeps bare citations separate", async (t) => {
  const { complete } = await import("../agent/model.js");
  const bodies = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return url.pathname.endsWith("/responses")
      ? Response.json({
          output: [],
          citations: [
            "https://example.org/a",
            "https://example.org/a",
            "invalid",
          ],
        })
      : Response.json({ choices: [{ message: { content: "ok" } }] });
  });
  for (const [host, model, fast] of [
    ["api.x.ai", "grok-4.7-latest", true],
    ["us.api.x.ai", "grok-4.6", true],
    ["api.x.ai", "grok-4.20-multi-agent", false],
    ["relay.example", "grok-4.7-latest", false],
  ]) {
    const config = { ...options, base: "https://" + host + "/v1", model };
    await complete({ ...config, messages: [] });
    assert.equal(bodies.at(-1).reasoning_effort, fast ? "low" : undefined);
    assert.deepEqual(await responsesSearch("xai", config), [
      { url: "https://example.org/a", title: "example.org", snippet: "" },
    ]);
    assert.equal(bodies.at(-1).reasoning?.effort, fast ? "low" : undefined);
  }
});
