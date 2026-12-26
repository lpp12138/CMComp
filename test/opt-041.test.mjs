import test from "node:test";
import assert from "node:assert/strict";
import { runAgentTurn } from "../src/agentChat.js";

test("combined recommendation constraints survive conflicting tool arguments and an oversized reply", async () => {
  const rows = ["OtherDay", "Favorite", "Alpha", "Alpha", "Beta", "Gamma", "Delta"].map((name, i) => ({
    id: name, webId: String(i === 3 ? 2 : i), name, day: i ? 2 : 1, marked: i === 1,
    hall: "東1", space: i === 3 ? "A02a" : "A0" + i + "a",
  }));
  const days = [];
  const context = {
    t: { id: "personal", event: "C109", booths: [], items: [] },
    isLocal: true, capabilities: { catalog: true },
    searchOfficial: async (_, day) => {
      days.push(day);
      return { results: rows };
    },
  };
  let final;
  const answer = await runAgentTurn({
    question: "只看第2天，排除第1天，不要我已收藏的社团，找两个角色都画的三家社团",
    getContext: () => context,
    report: (message) => { final = message; },
    signal: new AbortController().signal,
    complete: async ({ messages }) => {
      const tool = messages.find(m => m.role === "tool");
      if (!tool) return { tool_calls: [{
        id: "lookup", type: "function",
        function: { name: "web_catalog", arguments: '{"day":1,"marked":true,"limit":4}' },
      }] };
      const { results } = JSON.parse(tool.content);
      assert.deepEqual(results.map(r => r.name), ["Alpha", "Beta", "Gamma", "Delta"]);
      return { content: results.map(r => "- " + r.name + "\n  - 目录简介").join("\n") +
        "\n[[cards:" + results.map(r => r.card).join(",") + "]]" };
    },
  });
  assert.deepEqual(days, [2]);
  assert.doesNotMatch(answer, /Delta|Favorite|OtherDay/);
  assert.match(answer, /Gamma/);
  assert.deepEqual(final.matches.map(m => m.id), ["Alpha", "Beta", "Gamma"]);
});
