import test from "node:test";
import assert from "node:assert/strict";
import { menuSearch } from "../agent/menuSearch.js";

const pixiv = "https://www.pixiv.net/users/456";
const works = [71, 72, 73].map((id) => "https://www.pixiv.net/artworks/" + id);
const original = "https://x.com/author/status/123";

for (const cited of [true, false]) {
  test(
    "three Pixiv works before an " +
      (cited ? "eligible" : "uncited") +
      " X menu",
    async (t) => {
      const text = [
        "ACCOUNT " + pixiv,
        ...works.map((url) => "MENU " + url + " C109 お品書き"),
        "MENU " + original + " C109 お品書き",
      ].join("\n");
      t.mock.method(globalThis, "fetch", async (_, init) =>
        init?.method === "POST"
          ? Response.json({
              status: "completed",
              citations: cited ? [...works, original] : works,
              output: [
                { type: "web_search_call", status: "completed" },
                { type: "message", content: [{ type: "output_text", text }] },
              ],
            })
          : new Response(null, { status: 404 }),
      );
      const reads = [];
      const { posts } = await menuSearch(
        {
          base: "https://api.x.ai/v1",
          model: "grok-4.7",
          event: "C109",
          target: { name: "Snow", pixiv },
        },
        undefined,
        async (id) => {
          reads.push(id);
          return {
            menuUrl: original,
            handle: "author",
            images: ["https://pbs.twimg.com/media/menu.jpg"],
            text: "C109 お品書き",
          };
        },
      );
      assert.deepEqual(reads, cited ? ["123"] : []);
      assert.equal(posts.length, 3);
      if (cited) {
        assert.equal(posts[0].menuUrl, original);
        assert.equal(posts[0].verified, true);
      }
      const previews = posts.slice(cited ? 1 : 0);
      assert.ok(
        previews.every((p) => works.includes(p.menuUrl) && !p.verified),
      );
      assert.equal(
        new Set(previews.map((p) => p.menuUrl)).size,
        previews.length,
      );
    },
  );
}
