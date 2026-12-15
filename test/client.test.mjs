import test from "node:test";
import assert from "node:assert/strict";
import { parseRows } from "../src/client.js";
test("CSV preserves escaped names and accepts Japanese hall labels", () => {
  const [v] = parseRows(
    '社团名,天数,展馆,摊位号,社交主页,Circle.ms,品书原帖\n"A, B",3,東2,あ-15a',
  );
  assert.equal(v.name, "A, B");
  assert.equal(v.hall, "东2");
  assert.equal(v.marked, true);
  assert.equal(parseRows("A\t1\t西1\tA-01a")[0].day, 1);
  assert.throws(() => parseRows("A,4,西1,A-01a"));
});
test("catalog rows are unmarked with optional metadata", () => {
  const [row] = parseRows(
    "例,3,東1,ア16a,,,,作者,题材,简介,https://example.org/a.jpg",
    true,
  );
  assert.equal(row.marked, false);
  assert.equal(row.author, "作者");
  assert.equal(row.thumbnailUrl, "https://example.org/a.jpg");
  assert.throws(
    () => parseRows("Header,ComicMarketCD-ROMCatalog,109", true),
    /官方/,
  );
});
