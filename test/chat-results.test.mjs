import test from "node:test";
import assert from "node:assert/strict";
import { finalCards, parseReply } from "../src/chatResults.js";

const garden = { id: "garden", card: 1, name: "Snow Garden" };
const rain = { id: "rain", card: 2, name: "Rain" };
function ids(reply, matches = [garden, rain], fresh = false, checks) {
  const { answer, selection } = parseReply(reply);
  return (
    finalCards([{ matches }], answer, fresh, selection, checks)?.matches.map(
      (row) => row.id,
    ) ?? []
  );
}

test("an explicit recommendation can recover a mistaken none in each language", () => {
  for (const answer of [
    "推荐 **Snow Garden**，不推荐 Rain。",
    "推荐 Snow Garden（本届新刊未确认）。",
    "I recommend Snow Garden for past work but no new release is confirmed.",
    "推薦 Ｓｎｏｗ　Ｇａｒｄｅｎ。",
    "Snow Garden がおすすめです。",
    "I recommend Snow Garden. Rain isn't a match.",
  ])
    assert.deepEqual(ids(answer + "\n[[cards:none]]"), ["garden"], answer);
  assert.deepEqual(ids("推荐 Snow Garden, Rain。[[cards:none]]"), [
    "garden",
    "rain",
  ]);
  assert.deepEqual(ids("推荐：\n1. Rain\n2. Snow Garden\n[[cards:none]]"), [
    "rain",
    "garden",
  ]);
});

test("don't recover incidental, rejected or ambiguous names", () => {
  for (const answer of [
    "查到了 Snow Garden。",
    "不推荐 Snow Garden。",
    "不推薦：\n- Snow Garden",
    "Snow Garden はおすすめできません。",
    "I wouldn't recommend Snow Garden.",
    "<think>推荐 Snow Garden</think>没有合适的社团。",
  ])
    assert.deepEqual(ids(answer + "\n[[cards:none]]"), [], answer);
  assert.deepEqual(ids("不推荐 Snow Garden。"), []);
  const same = [garden, { ...rain, name: "SNOW GARDEN" }];
  assert.deepEqual(ids("推荐 Snow Garden。[[cards:none]]", same), []);
  assert.deepEqual(ids("推荐 Snow Garden。", same), []);
  assert.deepEqual(ids("[[cards:2]]", same), ["rain"]);
  assert.deepEqual(ids("[[cards:99]]", same), []);
});

test("a mistaken none cannot override missing or conflicting web evidence", () => {
  const answer = "推荐 Snow Garden。[[cards:none]]";
  for (const status of ["conflict", "unmatched", "partial", "local"]) {
    assert.deepEqual(ids(answer, [{ ...garden, crossCheck: { status } }]), []);
  }
  const matches = [{ ...garden, crossCheck: { status: "identity" } }];
  assert.deepEqual(ids(answer, matches), ["garden"]);
  assert.deepEqual(
    ids(answer, matches, false, new Map([[garden.id, { status: "conflict" }]])),
    [],
  );
});

test("fresh recommendations can return six unmarked circles", () => {
  const matches = Array.from({ length: 8 }, (_, i) => ({
    id: String(i + 1),
    card: i + 1,
    name: "Circle " + (i + 1),
    marked: i === 1,
  }));
  const expected = ["1", "3", "4", "5", "6", "7"];
  assert.deepEqual(ids("[[cards:1,2,3,4,5,6,7,8]]", matches, true), expected);
  assert.deepEqual(
    ids(
      "推荐 " + matches.map((row) => row.name).join("、") + "[[cards:none]]",
      matches,
      true,
    ),
    expected,
  );
});
