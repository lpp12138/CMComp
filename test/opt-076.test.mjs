import assert from "node:assert/strict";
import test from "node:test";
import { findMenuSources } from "../agent/menuSearch.js";

const title = "花畑".repeat(125);
for (const label of ["価格表", "お品書き", "ＭＥＮＵ", "頒布物一覧"]) {
  test("menu evidence near the end of a long combined result: " + label, async (t) => {
    const snippet = "🌸".repeat(205) + "C109 " + label + " 東A01a";
    t.mock.method(globalThis, "fetch", async () =>
      Response.json({
        results: [
          { url: "https://example.org/event", title, snippet },
          { url: "https://example.org/about", title, snippet: "About" },
        ],
      }),
    );
    const posts = await findMenuSources({
      base: "https://ollama.com",
      key: "fixture",
      circle: "花畑",
      event: "C109",
    });
    assert.deepEqual(posts.map((p) => p.menuUrl), ["https://example.org/event"]);
    assert.ok(posts[0].text.includes("C109 " + label + " 東A01a"));
    assert.ok(posts[0].text.length <= 450);
    assert.ok(posts[0].text.isWellFormed());
    assert.equal(posts[0].verified, false);
  });
}
