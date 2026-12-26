import assert from "node:assert/strict";
import test from "node:test";
import { menuSearch } from "../agent/menuSearch.js";

for (const citationOnly of [false, true]) {
  test(`X fallback checks each author before seconds (last author citation only: ${citationOnly})`, async (t) => {
    const handles = ["alice", "bob", "cat"];
    const citations = handles.flatMap((handle, i) =>
      [1, 2].map((n) => `https://x.com/${handle}/status/${i + 1}${n}`),
    );
    t.mock.method(globalThis, "fetch", async (url) => {
      if (String(url).includes("tweet-result"))
        return Response.json({ __typename: "TweetTombstone" });
      return Response.json({
        citations,
        output: [{
          type: "message",
          content: [{
            type: "output_text",
            text: citations.slice(0, citationOnly ? 4 : 6).join("\n"),
          }],
        }],
      });
    });
    const reads = [];
    const results = await menuSearch(
      { handles, base: "https://example.org/v1", model: "grok", event: "C109" },
      undefined,
      async (id) => {
        reads.push(id);
        const handle = handles[Number(id[0]) - 1];
        return {
          handle,
          menuUrl: `https://x.com/${handle}/status/${id}`,
          text: "C109 お品書き",
          images: [`https://pbs.twimg.com/media/${id}.jpg`],
        };
      },
    );
    assert.deepEqual(reads, ["11", "21", "31"]);
    assert.deepEqual(results.filter((p) => p.verified).map((p) => p.handle), handles);
    assert.equal(results.length, 6);
  });
}
