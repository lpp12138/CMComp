import assert from "node:assert/strict";
import test from "node:test";
import { runAgentTurn } from "../src/agentChat.js";
import { memoryCommand, notesForModel } from "../src/chatMemory.js";

const note = memoryCommand("记住：以后推荐时默认排除已收藏的社团").note;
let now = Date.now();
const all = ["rose", "lake"];
async function lookup(
  notes,
  question = "找第2天的社团",
  marked,
  enabled = true,
) {
  const cards = [];
  let toolIds;
  let approvals = 0;
  const ctx = {
    isLocal: true,
    t: { id: "personal", event: "C109", booths: [], items: [] },
    capabilities: { catalog: true },
    searchOfficial: async () => ({
      results: [
        { id: "rose", name: "Rose", day: 2, marked: false },
        { id: "lake", name: "Lake", day: 2, marked: true },
      ],
      total: 2,
    }),
  };
  await runAgentTurn({
    question,
    memories: notesForModel({ enabled, notes }),
    getContext: () => ctx,
    signal: new AbortController().signal,
    approve: ({ external }) => {
      assert.equal(external, true);
      approvals++;
      return true;
    },
    report: ({ matches }) => cards.push(...matches.map((row) => row.id)),
    complete: async ({ messages }) => {
      const reply = messages.find((message) => message.role === "tool");
      if (reply) {
        const { results } = JSON.parse(reply.content);
        toolIds = results.map((row) => row.id);
        return {
          content:
            results.map((r) => r.name).join("、") +
            " [[cards:" +
            results.map((r) => r.card).join(",") +
            "]]",
        };
      }
      return {
        tool_calls: [
          {
            id: "catalog",
            type: "function",
            function: {
              name: "web_catalog",
              arguments: JSON.stringify({ query: "花", day: 2, marked }),
            },
          },
        ],
      };
    },
  });
  assert.equal(approvals, enabled ? 1 : 0);
  assert.deepEqual(cards, toolIds);
  return cards;
}

test("saved favorite exclusions survive omitted or conflicting model filters", async (t) => {
  t.mock.method(Date, "now", () => (now += 2000));
  assert.deepEqual(await lookup([note]), ["rose"]);
  assert.deepEqual(
    await lookup(["Always exclude my favorites"], undefined, true),
    ["rose"],
  );
  assert.deepEqual(
    await lookup([note], "第2天这次不要排除我已经收藏的社团", false),
    all,
  );
  assert.deepEqual(await lookup([note], "第2天只看我的收藏", true), ["lake"]);
  assert.deepEqual(await lookup([note]), ["rose"]);
});

test("disabled, superseded and incidental notes do not force exclusions", async (t) => {
  t.mock.method(Date, "now", () => (now += 2000));
  assert.deepEqual(await lookup([note], undefined, undefined, false), all);
  assert.deepEqual(await lookup(["以后不要排除已收藏", note]), all);
  assert.deepEqual(
    await lookup(["这次排除已收藏", "我在研究排除已收藏的功能"]),
    all,
  );
});
