import test from "node:test";
import assert from "node:assert/strict";
import { webSources, compareCircle } from "../src/circleEvidence.js";
const circle = {
  name: "Ｓｎｏｗ Garden",
  author: "Hana",
  day: 2,
  hall: "东3",
  space: "ア07a",
  socialUrl: "https://twitter.com/SnowCircle",
};
function check(snippet, url, origin = "circle") {
  const sources = webSources([{ title: "", snippet, url }], "C109");
  return compareCircle(circle, sources, "C109", origin);
}
test("cross-checks one web source at a time with Circle's event, date, hall and side", () => {
  const source = "https://example.org/circle";
  assert.deepEqual(check("C109 12/30 Snow Garden 東３「ア」０７ａ", source), {
    source: 1,
    url: source,
    status: "space",
    origin: "circle",
  });
  assert.equal(check("Snow Garden 2026年12月30日 東ア7a").status, "space");
  assert.equal(check("Snow Garden C109 1日目 東3ア07a").field, "day");
  assert.equal(check("Snow Garden C109 Day 2 東3ア07b").field, "space");
  assert.equal(check("Snow Garden C109 Day 2 西3ア07a").field, "space");
  assert.equal(check("Snow Garden C109 Day 2 東3あ07a").field, "space");
  assert.equal(check("Snow Garden C109 Day 2 東3ア07ab").status, "partial");
  assert.equal(
    check("Snow Garden C109 Day 2 東3ア07a 西1ア03b").status,
    "partial",
  );
  const split = webSources(
    [{ title: "Snow Garden C109 Day 2" }, { title: "Someone else 東3ア07a" }],
    "C109",
  );
  assert.equal(
    compareCircle(circle, split, "C109", "circle").status,
    "partial",
  );
});
test("distinguishes creator identity, prior works, unlinked rows and missing evidence", () => {
  assert.equal(
    check("同人イラスト", "https://x.com/snowcircle/status/12").status,
    "identity",
  );
  assert.equal(check("Snow Garden Hana").status, "identity");
  assert.equal(check("Snow Garden C108 Day 1 西1イ24b").status, "past");
  assert.equal(check("Snow Garden C110").field, "event");
  assert.equal(check("Snow Garden", undefined, "cache").origin, "cache");
  assert.equal(check("Snow Garden", undefined, null).status, "local");
  assert.equal(check("Snow Gardens").status, "unmatched");
  assert.equal(check("C109 Day 2 東3ア07a").status, "unmatched");
  assert.equal(check("Snow Garden", "javascript:void(0)").url, undefined);
});

test("author aliases need independent seat evidence, including day and AB side", async () => {
  const { recommendedBooths } = await import("../src/circleEvidence.js");
  const booths = [
    { id: "pair", name: "Flowers!", hall: "东3", space: "ム53ab", day: 1 },
    { id: "single", name: "Print Club", hall: "东3", space: "ム39a", day: 1 },
    { id: "other", name: "Other", hall: "东3", space: "ム39b", day: 1 },
  ];
  const match = (answer, title) =>
    recommendedBooths(
      answer,
      webSources([{ title, url: "https://example.org/source" }], "C109"),
      booths,
      "C109",
    );
  assert.deepEqual(
    match(
      "1. **Aster**（1日目 東3ム-39a）\n2. **flowers**（1日目 東3ム53ab）",
      "C109 Aster 1日目 東3ム39a",
    ).map((i) => i.row?.id),
    ["single"],
  );
  assert.equal(
    match(
      "1. **flowers**（1日目 東3ム53ab）",
      "C109 Flowers 1日目 東3ム53ab",
    )[0].row.id,
    "pair",
  );
  for (const title of [
    "Aster",
    "C108 Aster 1日目 東3ム39a",
    "C109 Aster 2日目 東3ム39a",
    "C109 Aster 1日目 東3ム39b",
    "Aster 東3ム39ab",
  ]) {
    const [lead] = match("1. **Aster**（1日目 東3ム39a）", title);
    assert.equal(lead.row, undefined);
    assert.equal(lead.url, "https://example.org/source");
  }
  assert.deepEqual(match("1. **Unknown**（1日目 東3ム39a）", "Aster"), []);
  assert.deepEqual(match("1. **Aster** 不符合要求。", "Aster"), []);
});
