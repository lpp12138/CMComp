import test from "node:test";
import assert from "node:assert/strict";
import { canExpand, findWords } from "../src/queryExpansion.js";
import { searchCircles } from "../src/discovery.js";

const model = {
  model: "test",
  base: "https://model.invalid",
  starredCuts: true,
};
test("directory expansion defaults on only for configured text queries", () => {
  assert.ok(canExpand(model, "蔚蓝档案"));
  for (const q of ["", "東１", "Ｊ３２ａｂ", "J33b 本", "南"])
    assert.equal(canExpand(model, q), false);
  for (const config of [
    {},
    { ...model, model: "" },
    { ...model, expandSearch: false },
  ])
    assert.equal(canExpand(config, "蔚蓝档案"), false);
});
test("aliases are bounded, normalized and never include settings or chatter", async () => {
  const ctrl = new AbortController();
  let body;
  const words = await findWords(model, "Blue", ctrl.signal, async (_, b) => {
    body = b;
    return {
      text: JSON.stringify([
        "ＢＬＵＥ",
        "ブルアカ",
        " ブルアカ ",
        null,
        "J32",
        "a",
        "b",
        "c",
        "d",
        "e",
        "f",
      ]),
    };
  });
  assert.equal(body.starredCuts, undefined);
  assert.deepEqual(body.messages.slice(1), [{ role: "user", content: "Blue" }]);
  assert.deepEqual(words, ["ブルアカ", "a", "b", "c", "d", "e"]);
  for (const request of [
    async () => ({ text: "invalid" }),
    async () => {
      throw Error();
    },
  ])
    assert.deepEqual(await findWords(model, "Blue", ctrl.signal, request), []);
  ctrl.abort();
  assert.deepEqual(
    await findWords(model, "Blue", ctrl.signal, async () => ({
      text: '["test"]',
    })),
    [],
  );
});
test("local alias hits follow originals and respect all filters and limits", () => {
  const rows = [
    { id: 1, name: "ブルアカ", day: 1 },
    { id: 2, name: "蔚蓝档案 / ブルアカ", day: 1 },
    { id: 3, name: "ブルアカ", day: 2 },
  ];
  const search = (limit) =>
    searchCircles(rows, [], { query: "蔚蓝档案", day: 1, limit }, {}, [
      "ブルアカ",
      "ブル",
    ]).map((x) => x.id);
  assert.deepEqual(search(), [2, 1]);
  assert.deepEqual(search(1), [2]);
});
