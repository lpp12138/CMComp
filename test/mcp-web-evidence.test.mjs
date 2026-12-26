import assert from "node:assert/strict";
import test from "node:test";
import { searchWeb } from "../agent/webSearch.js";

const config = {
  model: "model",
  key: "test",
  query: "C109 花 お品書き",
};

test("Responses citations preserve distinct item IDs and the first URL, merging duplicate tracking links", async (t) => {
  const url = "https://example.org/store?id=1&utm_source=openai";
  const text = "花 C109 東A01a";
  const annotations = [
    { url: "https://key:private@example.org/" },
    { url, title: "花" },
    {
      url: "https://example.org/store?id=1",
      start_index: 0,
      end_index: Array.from(text).length,
    },
    { url: "https://example.org/store?id=2" },
    { url: "https://x.com/Hana/status/123?s=21" },
    { url: "https://twitter.com/hana/status/123" },
  ].map((a) => ({ type: "url_citation", ...a }));
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text, annotations }],
        },
      ],
    }),
  );
  const { results } = await searchWeb({
    ...config,
    base: "https://api.openai.com/v1",
  });
  assert.deepEqual(
    results.map((r) => r.url),
    [
      url,
      "https://example.org/store?id=2",
      "https://x.com/Hana/status/123?s=21",
    ],
  );
  assert.equal(results[0].snippet, text);
  assert.equal(results[1].snippet, "");
});

test("Gemini suggestions and grounded text stay together with valid citation links only", async (t) => {
  const annotations = [
    "https://example.org/",
    "https://user:pw@example.org/",
  ].map((url) => ({
    type: "url_citation",
    url,
    start_index: 1,
    end_index: 2,
  }));
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      status: "completed",
      steps: [
        {
          type: "google_search_result",
          result: [{ search_suggestions: "<div>suggestions</div>" }],
        },
        {
          type: "model_output",
          content: [{ type: "text", text: "🌷花", annotations }],
        },
      ],
    }),
  );
  const { results, grounding } = await searchWeb({
    ...config,
    base: "https://generativelanguage.googleapis.com/v1beta",
  });
  assert.deepEqual(results, []);
  assert.equal(grounding.annotations.length, 1);
  assert.equal(grounding.annotations[0].url, "https://example.org/");
  assert.equal(grounding.annotations[0].start_index, 2);
  assert.equal(grounding.text, "🌷花");
  assert.equal(grounding.renderedContent, "<div>suggestions</div>");
});

test(
  "Exa handles split UTF-8 SSE including notifications without waiting for stream close",
  { timeout: 2000 },
  async (t) => {
    const text =
      "Title: 花\nURL: https://example.org/c109\nPublished: 2026-12-01T00:00:00Z\nAuthor: N/A\nHighlights:\n" +
      "navigation ".repeat(100) +
      "花 お品書き 東A01a";
    const msg = JSON.stringify({
      id: 1,
      result: { content: [{ type: "text", text }] },
    });
    const data = new TextEncoder().encode(
      ': keepalive\r\n\r\ndata: {"method":"ping"}\r\n\r\nevent: message\r\ndata: ' +
        msg +
        "\r\n\r\n",
    );
    let cancelled = false;
    t.mock.method(
      globalThis,
      "fetch",
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              for (let i = 0; i < data.length; i += 7)
                controller.enqueue(data.slice(i, i + 7));
            },
            cancel() {
              cancelled = true;
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
    );
    const { results } = await searchWeb({ ...config, searchMode: "exa" });
    assert.equal(cancelled, true);
    assert.equal(results.length, 1);
    assert.equal(results[0].publishedAt, "2026-12-01T00:00:00Z");
    assert.match(results[0].snippet, /花 お品書き 東A01a/);
    assert.ok(results[0].snippet.length <= 450);
  },
);

test("Source-less text is a lead and cannot crowd out linked evidence", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      results: [
        { title: {}, snippet: {} },
        { title: "Broken", url: "javascript:alert(1)" },
        ...Array.from({ length: 6 }, (_, i) => ({ title: "lead" + i })),
        { title: "花", url: "https://example.org/book", content: "本" },
      ],
    }),
  );
  const { results } = await searchWeb({
    ...config,
    base: "https://ollama.com/v1",
  });
  assert.equal(results.length, 6);
  assert.equal(results[0].title, "花");
  assert.ok(results.slice(1).every((row) => row.unlinked));
});
