import { test } from "node:test";
import assert from "node:assert/strict";
import { runAgentTurn } from "../src/agentChat.js";
import { tr } from "../src/i18n.js";

async function recommend(count, selection) {
  let result, round = 0;
  const booths = Array.from({ length: 10 }, (_, i) => ({
    id: "booth-" + i, name: "Circle" + i, day: i === 9 ? 2 : 1,
    hall: "東1", space: "A0" + (i + 1) + "a", webId: String(i + 1),
  }));
  const context = {
    isLocal: true, capabilities: { catalog: true },
    t: { id: "personal", event: "C109", booths, items: [] },
    searchOfficial: async () => ({ results: booths }),
  };
  const answer = await runAgentTurn({
    question: "Day1 推荐" + count + "个社团",
    getContext: () => context,
    signal: new AbortController().signal,
    report: (line) => { result = line; },
    complete: async ({ messages }) => {
      if (!round++) return { tool_calls: [{
        id: "catalog", type: "function",
        function: { name: "web_catalog", arguments: '{"query":"Circle"}' },
      }] };
      assert.doesNotMatch(messages.at(-1).content, /Circle9/);
      return { content: booths.slice(0, 6).map((b, i) => (i + 1) + ". " + b.name).join("\n") +
        "\n[[cards:" + selection + "]]" };
    },
  });
  return { answer, result };
}

test("046 over-limit answers only expand explicitly selected live directory cards", async () => {
  const { answer, result } = await recommend(8, "1,2,3,4,5,6,99,8,8,7,9");
  assert.ok(answer.startsWith(tr("每次正文最多推荐 6 家社团。")), answer);
  assert.doesNotMatch(answer, /Circle[678]/);
  assert.equal(result.matches.length, 6);
  assert.deepEqual(result.moreMatches.map(m => m.directory.name), ["Circle7", "Circle6"]);
});

test("046 no padding when only six selected, no extra cards unless requested", async () => {
  const { result } = await recommend(8, "1,2,3,4,5,6");
  assert.equal(result.moreMatches, undefined);
  const normal = await recommend(6, "1,2,3,4,5,6,7,8");
  assert.equal(normal.result.matches.length, 6);
  assert.equal(normal.result.moreMatches, undefined);
  assert.ok(normal.answer.startsWith("1. Circle0"));
});
