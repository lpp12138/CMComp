import "./company-fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  webSources,
  compareCircle,
  recommendedBooths,
} from "../src/circleEvidence.js";
import { searchCircles } from "../src/discovery.js";
import { boothMatches } from "../src/layout.js";
import { missingCompanies } from "../src/companies.js";
import { findWords } from "../src/queryExpansion.js";

test("C blocks and unnumbered halls preserve location evidence", () => {
  const row = { name: "Test Circle", day: 1, hall: "东1", space: "C12A" };
  const title = "Test Circle C109 1日目 東C12a";
  const sources = webSources([{ title }], "C109");
  assert.deepEqual([...sources[0].editions], ["C109"]);
  assert.equal(compareCircle(row, sources, "C109", "web").status, "space");
  assert.equal(
    recommendedBooths(
      "- **Test Circle** C109 1日目 东1馆C12a",
      sources,
      [row],
      "C109",
    )[0].row,
    row,
  );
  assert.equal(
    recommendedBooths(
      "- **Test Circle** C109 1日目 東C12a",
      sources,
      [row],
      "C109",
    )[0].row,
    row,
  );
  const old = webSources([{ title: "Test Circle 2日目 西c34b" }], "C109");
  assert.equal(old[0].editions.size, 0);
  assert.notEqual(compareCircle(row, old, "C109", "web").status, "conflict");
});
test("ambiguous desk queries also match merchandise and corporate numbers", async () => {
  const row = {
    day: 1,
    space: "A01a",
    hall: "东1",
    name: "東京東方",
    note: "R18 B2 A4",
  };
  for (const query of ["R18", "B2", "A4", "东京东方"]) {
    assert.ok(boothMatches(row, query));
    assert.equal(searchCircles([row], [], { query }).length, 1);
  }
  const company = missingCompanies([], 1).find((b) => b.hall.startsWith("西"));
  for (const query of [company.space, "西3・4"])
    assert.equal(searchCircles([company], [], { query }).length, 1);
  assert.ok(
    !missingCompanies([{ ...company, id: "other", hall: "西3" }], 1).some(
      (b) => b.id === company.id,
    ),
  );
  const result = await findWords(
    { base: "https://example.com", model: "test" },
    "B2",
    new AbortController().signal,
    async () => ({ text: '[internal]</reasoning>["タペストリー"]' }),
  );
  assert.deepEqual(result.words, ["タペストリー"]);
});
