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
