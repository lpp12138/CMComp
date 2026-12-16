import test from "node:test";
import assert from "node:assert/strict";
import { nativeSearch } from "../agent/nativeSearch.js";
const config = {
  model: "claude-sonnet-4-6",
  key: "fixture",
  query: "コミケ 花",
};
test("Claude search uses one native tool call and preserves source-specific excerpts", async (t) => {
  const signal = new AbortController().signal;
  const url = "https://example.org/book";
  t.mock.method(globalThis, "fetch", async (endpoint, options) => {
    assert.equal(endpoint, "https://api.anthropic.com/v1/messages");
    assert.equal(options.signal, signal);
    assert.equal(options.headers["x-api-key"], config.key);
    const data = JSON.parse(options.body);
    assert.equal(data.model, config.model);
    assert.equal(data.tools[0].max_uses, 1);
    assert.match(data.messages[0].content, /コミケ 花/);
    return Response.json({
      content: [
        {
          type: "web_search_tool_result",
          content: Array.from({ length: 7 }, (_, i) => ({
            type: "web_search_result",
            title: "Book " + i,
            url: i === 6 ? url : url + i,
            encrypted_content: "hidden",
          })),
        },
        {
          type: "text",
          text: "No general answer should be attributed to a source",
          citations: [
            {
              type: "web_search_result_location",
              url,
              cited_text: "東3 ム-39a",
            },
          ],
        },
      ],
    });
  });
  const results = await nativeSearch("anthropic", config, signal);
  assert.equal(results.length, 6);
  assert.deepEqual(results[0], { title: "Book 6", url, snippet: "東3 ム-39a" });
  assert.equal(results[1].snippet, "");
});
test("Claude distinguishes an empty search from errors and unsupported tools", async (t) => {
  const queue = [
    Response.json({
      content: [{ type: "web_search_tool_result", content: [] }],
    }),
    Response.json({
      content: [
        {
          type: "web_search_tool_result",
          content: {
            type: "web_search_tool_result_error",
            error_code: "unavailable",
          },
        },
      ],
    }),
    Response.json({ content: [{ type: "text", text: "model memory" }] }),
    new Response(null, { status: 429 }),
  ];
  t.mock.method(globalThis, "fetch", async () => queue.shift());
  assert.deepEqual(await nativeSearch("anthropic", config), []);
  for (const err of [/unavailable/, /unavailable/, /429/])
    await assert.rejects(nativeSearch("anthropic", config), err);
});

const google = { ...config, model: "gemini-3-flash-preview" };
test("Gemini keeps grounded output and suggestions together, with JS citation offsets", async (t) => {
  const signal = new AbortController().signal;
  const source = {
    type: "url_citation",
    title: "花",
    url: "https://example.org/flower",
  };
  t.mock.method(globalThis, "fetch", async (endpoint, options) => {
    assert.equal(
      endpoint,
      "https://generativelanguage.googleapis.com/v1beta/interactions",
    );
    assert.equal(options.signal, signal);
    assert.equal(options.headers["x-goog-api-key"], google.key);
    assert.equal(options.headers["Api-Revision"], "2026-05-20");
    const body = JSON.parse(options.body);
    assert.equal(body.model, google.model);
    assert.equal(body.store, false);
    assert.deepEqual(body.tools, [{ type: "google_search" }]);
    assert.match(body.input, /コミケ 花/);
    return Response.json({
      status: "completed",
      steps: [
        {
          type: "thought",
          content: [{ type: "text", text: "private thought" }],
        },
        {
          type: "google_search_result",
          result: [{ search_suggestions: "<div>first</div>" }],
        },
        {
          type: "google_search_result",
          result: [{ search_suggestions: "<div>second</div>" }],
        },
        {
          type: "model_output",
          content: [
            { type: "text", text: " 花 " },
            {
              type: "text",
              text: "🌷東3\n",
              annotations: [{ ...source, start_index: 1, end_index: 3 }],
            },
          ],
        },
      ],
    });
  });
  const response = await nativeSearch("gemini", google, signal);
  assert.deepEqual(response, {
    text: " 花 🌷東3\n",
    renderedContent: "<div>first</div><div>second</div>",
    annotations: [{ ...source, start_index: 5, end_index: 7 }],
  });
});
test("Gemini rejects incomplete, ungrounded and failed responses", async (t) => {
  const queue = [
    Response.json({
      status: "completed",
      steps: [
        {
          type: "model_output",
          content: [{ type: "text", text: "No search" }],
        },
      ],
    }),
    Response.json({
      status: "completed",
      steps: [
        {
          type: "google_search_result",
          result: [{ search_suggestions: "<div>suggestions</div>" }],
        },
      ],
    }),
    Response.json({ status: "failed" }),
    new Response(null, { status: 403 }),
  ];
  t.mock.method(globalThis, "fetch", async () => queue.shift());
  for (const err of [/unavailable/, /unavailable/, /unavailable/, /403/])
    await assert.rejects(nativeSearch("gemini", google), err);
});
