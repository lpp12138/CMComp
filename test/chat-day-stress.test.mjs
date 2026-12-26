import { test } from "node:test";
import assert from "node:assert/strict";
import { runAgentTurn } from "../src/agentChat.js";
import {
  capRecommendations,
  discoveryLimits,
  reviewDiscovery,
} from "../src/chatDiscovery.js";

const requests = [
  ["只看首日的社团，推荐两家", 1, 2],
  ["篩選第三天，只要兩個", 3, 2],
  ["第二天，优先游戏题材，挑选三家", 2, 3],
  ["D２, show me 2 unstarred circles", 2, 2],
  ["Day two only, list four circles", 2, 4],
  ["On the first day, give me one recommendation", 1, 1],
  ["Day #3, prefer games, top five", 3, 5],
  ["2nd day only, up to 4 booths", 2, 4],
  ["2日目のサークルを３件だけ", 2, 3],
  ["二日目に出るサークルから２サークル", 2, 2],
  ["둘째 날 서클 두 곳 추천", 2, 2],
  ["１일차 서클 3개만", 1, 3],
  ["첫날 출전하는 서클 한 곳", 1, 1],
  ["Day 2, 3 circles", 2, 3],
  ["只要第二天，Day 2 最多３家", 2, 3],
  ["只看第2天，排除第1天", 2, 6],
  ["排除第１天，只看第二天，推薦兩家", 2, 2],
  ["Day two only, skip Day 1", 2, 6],
  ["1日目を除いて、2日目だけ", 2, 6],
  ["첫날 제외, 둘째 날만", 2, 6],
];
test("date and quantity restrictions survive width, script and word variants", () => {
  for (const [question, day, limit] of requests)
    assert.deepEqual(discoveryLimits(question), { day, limit }, question);
});

test("negation, preferences, ranges and incidental numbers are not single-day requests", () => {
  for (const question of [
    "except for Day 2",
    "other than the third day",
    "exclude day 3",
    "prefer day 1",
    "not only day 1",
    "1日目を除いて",
    "2日目以外",
    "1日目から",
    "初日優先",
    "2일차는 제외",
    "첫날 빼고",
    "第2天優先",
    "不想看第三天",
    "Day 1 or 2",
    "Day 1–3",
    "Day 1 and Day 2",
    "第1天至第3天",
    "第1天和第2天对比，排除第3天",
    "只看第2天，排除第2天",
    "排除第1天和第2天",
    "exclude Day 1 and Day 2",
    "排除第1天，第2天优先",
    "Sunday 2 PM",
    "Day1Studio",
    "東 1 D02a",
    "D2a",
    "12日目",
    "day 12",
  ])
    assert.equal(discoveryLimits(question).day, undefined, question);
});

test("minimum counts, alternatives and unrelated numbers do not constrain results", () => {
  for (const question of [
    "at least two circles",
    "give me 2 or 3 circles",
    "第1天找至少2个社团",
    "３件以上",
    "2-4 circles",
    "１２サークル",
    "2일차 서클 3개 이상",
    "只找收藏色 2 的社团",
    "Day 3, prefer Hall 1",
  ])
    assert.equal(discoveryLimits(question).limit, 6, question);
});

test("review catches mixed-day prose in each supported language and honors the global six-card cap", () => {
  for (const text of [
    "D1",
    "Day one",
    "first day",
    "初日",
    "第一天",
    "1일차",
    "첫날",
  ]) {
    assert.ok(
      reviewDiscovery("1. Snow · " + text, { day: 2, limit: 1 }, []).length,
      text,
    );
  }
  assert.deepEqual(
    reviewDiscovery("1. Sunday 2 PM · Day 3", { day: 3, limit: 1 }, []),
    [],
  );
  const rows = Array.from({ length: 8 }, (_, i) => i + 1 + ". Shop " + i);
  assert.equal(
    capRecommendations(rows.join("\n"), 6),
    rows.slice(0, 6).join("\n"),
  );
});

test("contradictory model day and marked flags cannot bypass explicit multilingual restrictions", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => (now += 3000));
  for (const question of [
    "D2 only, show me two circles, exclude my favorites",
    "二日目のサークルを２件、お気に入りを除外",
    "第２天只要兩個，排除已收藏",
    "只看第2天，排除第1天，排除已收藏，只要两家",
    "둘째 날 서클 두 곳 추천, 즐겨찾기 제외",
  ]) {
    const days = [],
      displayed = [];
    let returned;
    const ctx = {
      t: { id: "personal", event: "C109", booths: [], items: [] },
      isLocal: true,
      capabilities: { catalog: true },
      searchOfficial: async (query, day) => {
        days.push(day);
        const results = ["Snow", "Lake", "Rose", "Cloud", "Tree"].map(
          (name, i) => ({
            id: name.toLowerCase(),
            name,
            day: i === 0 ? 1 : 2,
            marked: i === 1,
          }),
        );
        return { results, total: results.length };
      },
    };
    const answer = await runAgentTurn({
      question,
      getContext: () => ctx,
      signal: new AbortController().signal,
      report: ({ matches }) => displayed.push(...matches.map((m) => m.id)),
      complete: async ({ messages }) => {
        const result = messages.find((m) => m.role === "tool");
        if (!result)
          return {
            tool_calls: [
              {
                id: "lookup",
                type: "function",
                function: {
                  name: "web_catalog",
                  arguments: JSON.stringify({
                    day: 1,
                    query: "art",
                    marked: true,
                  }),
                },
              },
            ],
          };
        returned = JSON.parse(result.content).results;
        // The simulated model over-recommends even after a correction request.
        return {
          content:
            returned.map((r, i) => i + 1 + ". " + r.name).join("\n") +
            "\n[[cards:" +
            returned.map((r) => r.card).join(",") +
            "]]",
        };
      },
    });
    assert.deepEqual(days, [2], question);
    assert.deepEqual(
      returned.map((r) => r.id),
      ["rose", "cloud", "tree"],
      question,
    );
    assert.deepEqual(displayed, ["rose", "cloud"], question);
    assert.equal(answer, "1. Rose\n2. Cloud", question);
  }
});

test("wrong-day retry or failed review cannot publish the rejected answer", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => (now += 5000));
  for (const timeout of [false, true]) {
    const ctx = {
      t: { id: "personal", event: "C109", booths: [], items: [] },
      isLocal: true,
      capabilities: { catalog: true },
      searchOfficial: async () => ({
        results: [{ id: "b", name: "Snow", day: 2, space: "イ29b" }],
      }),
    };
    let n = 0;
    const answer = await runAgentTurn({
      question: "只查第二天的社团",
      getContext: () => ctx,
      signal: new AbortController().signal,
      report: () => assert.fail("no cards for rejected answer"),
      complete: async () => {
        if (++n === 1)
          return {
            tool_calls: [
              {
                id: "lookup",
                type: "function",
                function: {
                  name: "web_catalog",
                  arguments: '{"query":"Snow"}',
                },
              },
            ],
          };
        if (n === 3 && timeout) throw Error("模型请求超时");
        return { content: "1. Snow · Day 1 · 東 イ29b [[cards:1]]" };
      },
    });
    assert.equal(n, 3);
    assert.doesNotMatch(answer, /Snow|Day 1/);
  }
});
