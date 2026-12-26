import assert from "node:assert/strict";
import test from "node:test";
import { searchXMenus } from "../agent/xMenus.js";

const config = {
  base: "https://api.x.ai/v1",
  model: "grok-4.7-latest",
  event: "C109",
};

test("Latest X search keeps the requested edition for a returning author", async (t) => {
  const posts = [
    ["2027-08-12", "110"],
    ["2027-01-08", "108"],
    ["2027-01-07", "107"],
    ["2026-12-30", "106"],
  ];
  let query;
  t.mock.method(globalThis, "fetch", async (_, init) => {
    const body = JSON.parse(init.body);
    query = JSON.parse(body.input).query;
    const [{ from_date, to_date }] = body.tools;
    const [, id] = posts.find(
      ([date]) => date >= from_date && (!to_date || date < to_date),
    );
    const url = "https://x.com/alice/status/" + id;
    return Response.json({
      citations: [url],
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: url + " お品書き" }],
        },
      ],
    });
  });
  const [post] = await searchXMenus({ ...config, handles: ["alice"] });
  assert.equal(post.menuUrl, "https://x.com/alice/status/107");
  assert.match(query, /since:2026-11-14 until:2027-01-08/);
});

test("X circle searches bound both semantic and keyword tools by the final day", async (t) => {
  t.mock.method(globalThis, "fetch", async (_, init) => {
    const body = JSON.parse(init.body);
    const { query, targets } = JSON.parse(body.input);
    assert.equal(body.tools[0].from_date, "2027-06-30");
    assert.equal(body.tools[0].to_date, "2027-08-23");
    if (targets.length > 1) assert.match(query, /until:2027-08-23/);
    else assert.equal(query, "C110 例 お品書き");
    return Response.json({ output: [{ type: "x_search_call" }] });
  });
  for (const circles of [["例"], ["例", "別"]])
    await searchXMenus({ ...config, event: "C110", circles });
});
