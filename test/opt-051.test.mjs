import assert from "node:assert/strict";
import test from "node:test";
import { searchWeb } from "../agent/webSearch.js";

const text = (text) => ({ type: "text", text });
const search = () => searchWeb({ searchMode: "exa", query: "C109" });

for (const [label, content] of [
  ["missing content", undefined],
  ["empty content", []],
  ["blank text", [text("  \n")]],
  ["image only", [{ type: "image" }]],
  ["invalid block", [null]],
  ["provider error", [text("No results available due to a timeout")]],
  ["unusable source", [text("Title: Item\nURL: https://example.org/a\\b")]],
]) {
  test("Exa rejects " + label, async (t) => {
    t.mock.method(globalThis, "fetch", async () =>
      Response.json({ id: 1, result: { content } }),
    );
    await assert.rejects(search(), /Exa/);
  });
}

test("Exa accepts explicit zero hits in JSON and SSE", async (t) => {
  const reply = (message) => ({ id: 1, result: { content: [text(message)] } });
  let count = 0;
  t.mock.method(globalThis, "fetch", async () =>
    count++ === 0
      ? Response.json(reply("  No search results found.\n"))
      : new Response("data: " + JSON.stringify(reply("No results")) + "\n\n", {
          headers: { "content-type": "text/event-stream" },
        }),
  );
  for (let i = 0; i < 2; i++)
    assert.deepEqual(await search(), { query: "C109", results: [] });
});
