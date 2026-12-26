import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { runAgentTurn } from "../src/agentChat.js";

// Advance the clock between reads to skip the live directory rate limiter.
let now = Date.now();
beforeEach((t) => {
  t.mock.method(Date, "now", () => (now += 2000));
});

async function lookup(args, rows, question) {
  const days = [];
  const cards = [];
  const ctx = {
    t: { id: "personal", event: "C109", booths: [], items: [] },
    isLocal: true,
    capabilities: { catalog: true },
    searchOfficial: async (query, day) => {
      days.push(day);
      return {
        results: rows,
        total: rows.length,
        message: query + " · " + rows.length + "个社团",
      };
    },
  };
  let result;
  await runAgentTurn({
    question:
      question ??
      "只看第2天" +
        (args.marked == null ? "" : args.marked ? "已收藏" : "未收藏") +
        "的社团",
    getContext: () => ctx,
    report: ({ matches }) => cards.push(...matches),
    signal: new AbortController().signal,
    complete: async ({ messages }) => {
      const reply = messages.find((m) => m.role === "tool");
      if (reply) {
        result = JSON.parse(reply.content);
        return {
          content: result.results.length
            ? result.results.map((r) => r.name).join("、") +
              " [[cards:" +
              result.results.map((r) => r.card).join(",") +
              "]]"
            : "没有匹配的社团",
        };
      }
      return {
        tool_calls: [
          {
            id: "lookup",
            type: "function",
            function: { name: "web_catalog", arguments: JSON.stringify(args) },
          },
        ],
      };
    },
  });
  return { days, result, cards };
}

test("a day-only catalog search honors the user day before requesting a screen", async () => {
  const { days } = await lookup({ day: 1 }, []);
  assert.deepEqual(days, [2]);
});

test("only explicit favorite exclusions constrain missing model filters across languages", async () => {
  const rows = [
    { id: "snow", name: "Snow", day: 1, marked: false },
    { id: "rose", name: "Rose", day: 2, marked: false },
    { id: "lake", name: "Lake", day: 2, marked: true },
  ];
  for (const [request, exclude] of [
    ["只看第2天的社团，排除已收藏", true],
    ["第2天，不要已经收藏的社团", true],
    ["第2天，不要我已收藏的", true],
    ["第2天，不要我已經收藏的社團", true],
    ["第2天，不要 我 已 收藏 的社团", true],
    ["第2天，不要收藏这些社团", false],
    ["第2天，不要排除我已经收藏的社团", false],
    ["第2天只找未收藏的社團", true],
    ["第2天過濾掉已收藏的社團", true],
    ["Day 2, exclude my favourites", true],
    ["2日目、お気に入りを除外", true],
    ["Day 2 즐겨찾기 제외", true],
    ["第2天不要排除成人向，但排除已收藏", true],
    ["第2天不只看東館，排除已收藏", true],
    ["Day 2 don't exclude R18, but skip my favorites", true],
    ["2日目、お気に入りを除いて", true],
    ["Day 2 즐겨찾기에 등록한 서클은 제외해줘", true],
    ["第2天，参考我的收藏推荐", false],
    ["第2天不要排除已收藏", false],
    ["Day 2 based on my favorites", false],
    ["Day 2 don't exclude my favorites", false],
    ["2日目、お気に入りを除外しないで", false],
    ["Day 2 즐겨찾기 제외하지 마세요", false],
    ["第2天不要只推荐未收藏", false],
    ["第2天不要只顯示未收藏", false],
    ["第2天排除收藏数低于100的社团", false],
    ["Day 2 include my favorites, not only unstarred circles", false],
    ["2日目、お気に入りを除外せずに探して", false],
    ["Day 2 즐겨찾기를 제외 안 해도 돼", false],
  ]) {
    const { result, days, cards } = await lookup({ day: 1 }, rows, request);
    const expected = exclude ? ["rose"] : ["rose", "lake"];
    assert.deepEqual(days, [2], request);
    assert.equal(result.total, expected.length, request);
    assert.deepEqual(
      result.results.map((r) => r.id),
      expected,
      request,
    );
    assert.deepEqual(
      cards.map((r) => r.id),
      expected,
      request,
    );
  }
});

test("explicit favorite instructions override conflicting model filters", async () => {
  const rows = [
    { id: "rose", name: "Rose", day: 2, marked: false },
    { id: "lake", name: "Lake", day: 2, marked: true },
  ];
  for (const [question, marked, expected] of [
    ["第2天，不要我已收藏的社团", true, ["rose"]],
    ["第2天，不要排除已收藏", false, ["rose", "lake"]],
    ["第2天，不要排除我已经收藏的社团", false, ["rose", "lake"]],
  ]) {
    const { result, cards } = await lookup({ day: 2, marked }, rows, question);
    assert.deepEqual(result.results.map((r) => r.id), expected, question);
    assert.deepEqual(cards.map((r) => r.id), expected, question);
  }
});

test("catalog counts exclude other days and nonmatches before limiting the tool response", async () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({
    id: String(i),
    name: "Circle " + i,
    day: i === 0 ? 1 : 2,
    marked: i < 12,
  }));
  for (const [marked, expected] of [
    [true, 11],
    [false, 2],
  ]) {
    const { result } = await lookup({ query: "Circle", marked }, rows);
    assert.equal(result.total, expected);
    assert.equal(result.results.length, Math.min(10, expected));
    assert.doesNotMatch(result.message, /14/);
    assert.ok(result.message.includes(String(expected)));
  }
});
