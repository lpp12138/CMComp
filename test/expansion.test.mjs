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
  const { words } = await findWords(
    model,
    "Blue",
    ctrl.signal,
    async (_, b) => {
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
    },
  );
  assert.equal(body.starredCuts, undefined);
  assert.deepEqual(body.messages.slice(1), [{ role: "user", content: "Blue" }]);
  assert.deepEqual(words, ["ブルアカ", "a", "b", "c", "d", "e"]);
  for (const request of [
    async () => ({ text: "invalid" }),
    async () => {
      throw Error();
    },
  ])
    assert.deepEqual(
      (await findWords(model, "Blue", ctrl.signal, request)).words,
      [],
    );
  ctrl.abort();
  assert.deepEqual(
    await findWords(model, "Blue", ctrl.signal, async () => ({
      text: '["test"]',
    })),
    { words: [], status: "" },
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

test("expansion policy is isolated from normal chat and model defaults", async (t) => {
  const { complete } = await import("../agent/model.js");
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    requests.push(JSON.parse(opts.body));
    return Response.json({ choices: [{ message: { content: "[]" } }] });
  });
  for (const [host, name, effort, params] of [
    ["api.x.ai", "grok-4.7-latest", "auto", { reasoning_effort: "low" }],
    ["api.x.ai", "grok-4.7-latest", "default", {}],
    ["api.x.ai", "grok-4.3", "auto", { reasoning_effort: "none" }],
    ["api.x.ai", "grok-4.3", undefined, {}],
    [
      "relay.example",
      "x-ai/grok-4.7-latest",
      "low",
      { reasoning_effort: "low" },
    ],
    [
      "openrouter.ai",
      "x-ai/grok-4.7",
      "auto",
      { reasoning: { effort: "low" } },
    ],
    [
      "dashscope.aliyuncs.com",
      "qwen3.5-plus",
      "auto",
      { enable_thinking: false },
    ],
    ["api.z.ai", "glm-4.7", "auto", { thinking: { type: "disabled" } }],
    [
      "api.deepseek.com",
      "deepseek-v4-pro",
      "auto",
      { thinking: { type: "disabled" } },
    ],
    ["other.example", "custom", "auto", {}],
  ]) {
    await complete({
      base: "https://" + host + "/v1",
      model: name,
      messages: [],
      expandEffort: effort,
    });
    assert.deepEqual(requests.at(-1), {
      model: name,
      messages: [],
      stream: false,
      ...params,
    });
  }
});
test("Grok expansion accepts a fenced list after thinking, distinguishes failures and ignores cancellation", async () => {
  const ctrl = new AbortController();
  const run = (fn) => findWords(model, "音击", ctrl.signal, fn);
  assert.deepEqual(
    await run(async () => ({
      text: '<think>[omit]</think>\n```json\n["オンゲキ"]\n```',
    })),
    { words: ["オンゲキ"], status: "" },
  );
  assert.equal(
    (await run(async () => ({ text: "[]" }))).status,
    "没有找到其他别名",
  );
  assert.match((await run(async () => ({ text: "bad" }))).status, /失败/);
  assert.match(
    (
      await run(async () => {
        throw new DOMException("", "TimeoutError");
      })
    ).status,
    /超时/,
  );
  ctrl.abort();
  assert.equal((await run(async () => ({ text: "[]" }))).status, "");
});
