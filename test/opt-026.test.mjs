import assert from "node:assert/strict";
import test from "node:test";
import { searchCirclePage, searchCircles } from "../src/discovery.js";

const booths = [
  { id: 1, name: "Blue Star Studio" },
  { id: 2, name: "Blue Star" },
  { id: 3, name: "Blue Star Club" },
];

test("an exact multiword circle name ranks first in either input order", () => {
  for (const rows of [booths, [...booths].reverse()]) {
    const hits = searchCircles(rows, [], { query: "Blue Star" });
    assert.deepEqual(
      hits.map((b) => b.id),
      [2, ...rows.filter((b) => b.id !== 2).map((b) => b.id)],
    );
  }
});

test("normalized full matches rank before page truncation, within their query group", () => {
  const rows = [...booths, { id: 4, name: "星" }];
  const filter = { query: "星", limit: 1, explain: true };
  const aliases = ["ＢＬＵＥ　star"];
  for (const [offset, id] of [4, 2, 1, 3].entries()) {
    const page = searchCirclePage(rows, [], filter, {}, aliases, { offset });
    assert.equal(page.total, 4);
    assert.deepEqual(page.rows.map((b) => b.id), [id]);
  }
});
