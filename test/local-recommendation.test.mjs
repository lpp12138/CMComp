import test from "node:test";
import assert from "node:assert/strict";
import { runAgentTurn } from "../src/agentChat.js";
import { libraryFilter } from "../src/localRecommendation.js";
const booths = Array.from({ length: 15 }, (_, i) => ({
  id: "id" + i,
  day: i < 12 ? 1 : 2,
  hall: "東1",
  space: "A01a",
  name: "椿" + i,
  genre: i === 14 ? "春野 纱织 漫画" : "春野 纱织 插画",
}));
async function lookup(question, args, stale = false) {
  const matches = [];
  let rows;
  await runAgentTurn({
    question,
    history: stale ? [{ role: "assistant", cards: [{ id: "id0" }] }] : [],
    getContext: () => ({
      t: { id: "lib", event: "C109", name: "库", booths, items: [] },
      isLocal: true,
      viewGit: false,
      capabilities: { catalog: false, scan: false },
    }),
    signal: AbortSignal.timeout(5000),
    approve: async () => false,
    complete: async ({ messages }) => {
      const result = messages.find((m) => m.role === "tool");
      if (!result)
        return {
          tool_calls: [
            {
              id: "lookup",
              type: "function",
              function: {
                name: "search_circles",
                arguments: JSON.stringify(args),
              },
            },
          ],
        };
      rows = JSON.parse(result.content).results;
      return {
        content:
          "推荐 [[cards:" +
          (rows.map((x) => x.card).join(",") || (stale ? "1" : "none")) +
          "]]",
      };
    },
    report: (group) => matches.push(...group.matches),
  });
  return { rows, matches };
}
test("explicit local day overrides a conflicting tool day before pagination and caps selection", async () => {
  const { rows, matches } = await lookup(
    "只查我的个人库，推荐最多 1 个社团，第二天画《春野》的纱织，不要漫画。",
    { day: 1 },
  );
  assert.deepEqual(rows.map((x) => x.name).sort(), ["椿12", "椿13"]);
  assert.equal(matches.length, 1);
});
test("local evidence cannot be borrowed across titles or characters", async () => {
  for (const condition of [
    "画《冬日》的纱织",
    "画《春野》的阿星",
    "名称以山开头",
    "专门出飞机模型的",
  ]) {
    const { rows, matches } = await lookup(
      "仅查本地库，推荐社团，" + condition + "。",
      {},
    );
    assert.deepEqual(rows, []);
    assert.deepEqual(matches, []);
  }
});
test("loose comparisons, counts and alternatives do not turn into literal requirements", () => {
  for (const condition of [
    "限2个",
    "仅限第二天",
    "画《冬日》或者《春野》的",
    "类似《长空》",
    "优先画《冬日》的",
  ])
    assert.equal(libraryFilter("只查个人库，推荐，" + condition), undefined);
  assert.equal(libraryFilter("联网推荐，画《春野》的纱织"), undefined);
});

test("empty constrained library searches cannot resurrect an earlier card", async () => {
  const result = await lookup(
    "只查个人库，推荐，第二天画《春雨》的纱织。",
    {},
    true,
  );
  assert.deepEqual(result.rows, []);
  assert.deepEqual(result.matches, []);
});
