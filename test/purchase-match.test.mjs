import assert from "node:assert/strict";
import test from "node:test";
import { purchaseKeys } from "../src/purchaseMatch.js";

const identity = ({ day, name, space }) => JSON.stringify([day, name, space]);
const keys = (space, extra) =>
  purchaseKeys({ name: "Example", day: 1, space, ...extra }, identity);

test("purchase match folds width, dash variants and side case without merging sides or blocks", () => {
  for (const variant of ["ｱ－１６Ａ", "ア‐16a", "ア１６a"]) {
    assert.deepEqual(keys(variant), keys("ア16a"));
  }
  assert.deepEqual(keys("ア1AB"), keys("ア01ab"));
  assert.notDeepEqual(keys("ア16a"), keys("ア16b"));
  assert.notDeepEqual(keys("ア16a"), keys("ア16ab"));
  assert.notDeepEqual(keys("A01a"), keys("a01a"));
  assert.deepEqual(keys("イ03Ａ", { day: 3 }), keys("イ03a", { day: 3 }));
  assert.deepEqual(keys("", { webId: 3, sourceId: "4" }), ["w3", "s4"]);
});

test("corporate purchase match respects day and ignores incidental circle IDs", () => {
  const company = { corporate: true, boothId: 123, sourceId: 1, webId: "2" };
  const first = keys("１１１１", company);
  const second = keys("1111", { ...company, day: 2 });
  assert.equal(first[0], "c1:123");
  assert.ok(!second.some((k) => first.includes(k)));
  assert.ok(
    !keys("1111", { webId: 2, sourceId: 1 }).some((k) => first.includes(k)),
  );
  assert.deepEqual(first, keys("1111", company));
});
