import { test } from "node:test";
import assert from "node:assert/strict";
import { runAgentTurn } from "../src/agentChat.js";
import { finalCards, parseReply } from "../src/chatResults.js";

const catalog = [
  { id: "a", name: "Lily", day: 1, space: "ア10a", marked: false },
  { id: "b", name: "Ｌｉｌｙ", day: 2, space: "ア10b", marked: false },
  { id: "c", name: "Sora", day: 3, space: "イ12b", marked: true },
];

function history(cards, query) {
  return { role: "assistant", cards, query };
}

async function turn({ question = "再看这组", previous, complete, ctx = {} }) {
  const context = {
    t: {
      id: "personal",
      name: "Fixture",
      event: "C109",
      booths: catalog,
      items: [],
    },
    isLocal: true,
    viewGit: false,
    capabilities: {},
    ...ctx,
  };
  const reports = [];
  const answer = await runAgentTurn({
    question,
    history: previous,
    getContext: () => context,
    signal: new AbortController().signal,
    report: (report) => reports.push(report),
    approve: () => assert.fail("read-only test"),
    complete,
  });
  return {
    answer,
    reports,
    ids: reports.flatMap((r) => r.matches.map((m) => m.id)),
  };
}

test("long histories rebind only the newest twelve messages and deduplicate references", async () => {
  const previous = [
    history([{ id: "c" }], { query: "expired" }),
    ...Array.from({ length: 9 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      content: "filler " + i,
    })),
    history([{ id: "b", name: "stale" }, { id: "deleted" }, { id: "a" }], {
      query: "Lily",
    }),
    { role: "user", content: "最近一组" },
    history([{ id: "a" }, { id: "b" }], { query: "Recent" }),
  ];
  const { ids, reports } = await turn({
    previous,
    complete: async ({ messages }) => {
      assert.equal(messages.length, 14);
      assert.doesNotMatch(JSON.stringify(messages), /expired|stale|deleted/);
      const rows = [messages.at(-4), messages.at(-2)].map((m) =>
        JSON.parse(m.content).cards.map((r) => [r.id, r.card]),
      );
      assert.deepEqual(rows, [
        [
          ["b", 1],
          ["a", 2],
        ],
        [
          ["a", 2],
          ["b", 1],
        ],
      ]);
      return {
        content:
          "<thinking>[[cards:2]]</thinking>两家都要。\n[[cards:１、９９、１、２]]",
      };
    },
  });
  assert.deepEqual(ids, ["b", "a"]);
  assert.equal(reports[0].catalogQuery.query, "Recent");
});

test("follow-ups do not guess between same-name circles or resurface rejected matches", async () => {
  const previous = [history(catalog)];
  for (const [content, expected] of [
    ["推荐 Lily。", []],
    ["推荐 Lily。[[cards:none]]", []],
    ["推荐 Lily。[[cards:２]]", ["b"]],
    ["不推荐 Sora。", []],
    ["Lily 和 Sora 都不错。[[cards:1,2,3]]", ["a", "b", "c"]],
  ]) {
    const { ids } = await turn({
      previous,
      complete: async () => ({ content }),
    });
    assert.deepEqual(ids, expected, content);
  }
});

test("a stale or filtered card number cannot silently target a different named circle", async () => {
  const previous = [history(catalog)];
  for (const ref of [0, 3, 99]) {
    const { ids } = await turn({
      previous,
      question: "排除收藏",
      complete: async () => ({
        content: "还可以参考 LILY 与 Sora。[[cards:" + ref + "]]",
      }),
    });
    assert.deepEqual(ids, []);
  }
  const { ids } = await turn({
    previous,
    complete: async () => ({ content: "推荐 Sora。[[cards:999]]" }),
  });
  assert.deepEqual(ids, []);
});

test("the latest marked state supersedes an earlier unmarked reference", () => {
  const row = { ...catalog[0], card: 1 };
  const groups = [{ matches: [row] }, { matches: [{ ...row, marked: true }] }];
  assert.equal(finalCards(groups, "推荐 Lily。", true, [1]), undefined);
  assert.equal(finalCards(groups, "推荐 Lily。", true), undefined);
  assert.deepEqual(
    finalCards(groups, "推荐 Lily。", false, [1]).matches.map((r) => r.id),
    ["a"],
  );
});

test("mixed web and official results never rebind an old local reference to a web-only lead", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      results: [
        { title: "Sora C109", url: "https://example.org/lead" },
        { title: "Aster C109", url: "https://example.org/catalog" },
      ],
    }),
  );
  const call = (name, query) => ({
    type: "function",
    id: name,
    function: { name, arguments: JSON.stringify({ query }) },
  });
  let n = 0;
  const { ids, reports } = await turn({
    question: "查询这两家参展社团",
    previous: [history([catalog[2]])],
    ctx: {
      capabilities: { catalog: true, webSearch: true },
      modelSettings: () => ({ base: "https://ollama.com/v1", key: "fixture" }),
      searchOfficial: async () => ({
        results: [{ id: "live", name: "Aster", day: 2, space: "ア12a" }],
      }),
    },
    complete: async ({ messages }) => {
      if (n++ === 0)
        return {
          tool_calls: [
            call("web_search", "Sora Aster"),
            call("web_catalog", "Aster"),
          ],
        };
      const item = JSON.parse(messages.at(-1).content).results[0];
      assert.equal(item.card, 2);
      return { content: "1. **Sora**\n2. **Aster**\n[[cards:1,2]]" };
    },
  });
  assert.deepEqual(ids, ["live"]);
  assert.deepEqual(reports[0].leads, [
    { name: "Sora", url: "https://example.org/lead" },
  ]);
});

test("full-width card markers in multilingual answers retain the exact selected order", () => {
  const result = parseReply(
    "候補は次のとおりです。\n［［ＣＡＲＤＳ：２，１，２］］",
  );
  assert.deepEqual(result, {
    answer: "候補は次のとおりです。",
    selection: [2, 1],
  });
});

test("rolling follow-ups use the newly issued numbers even as earlier turns expire", async () => {
  const rows = Array.from({ length: 18 }, (_, index) => ({
    id: "local-" + index,
    name: ["Twin", "ＡＲＴ", "猫"][index % 3],
    day: (index % 3) + 1,
    space: "ア" + (index + 10) + "a",
    marked: false,
  }));
  const previous = [];
  for (let round = 0; round < 36; round++) {
    const cards = Array.from(
      { length: 6 },
      (_, n) => rows[(round * 5 + n) % rows.length],
    );
    const chosen = [cards[4], cards[0], cards[2]];
    previous.push({ role: "user", content: "查询 " + round }, history(cards));
    const result = await turn({
      previous,
      question: "第五、第一、第三家",
      ctx: {
        t: {
          id: "personal",
          name: "Fixture",
          event: "C109",
          booths: rows,
          items: [],
        },
      },
      complete: async ({ messages }) => {
        const latest = JSON.parse(messages.at(-2).content).cards;
        assert.deepEqual(
          latest.map((c) => c.id),
          cards.map((c) => c.id),
        );
        const refs = [4, 0, 2].map((i) => latest[i].card);
        return { content: "选择这三家。[[cards:" + refs.join("、") + "]]" };
      },
    });
    assert.deepEqual(
      result.ids,
      chosen.map((c) => c.id),
    );
    previous.push({ role: "assistant", content: result.answer });
  }
});

test("adjacent malformed prose cannot conceal a valid card marker", () => {
  const prefix = "ＡＢＣ「東１」[[unclosed ";
  assert.deepEqual(parseReply(prefix + "[[cards:2]]"), {
    answer: prefix.trim(),
    selection: [2],
  });
  assert.deepEqual(parseReply("［［旧作］］ [[cards:ＮＯＮＥ]]"), {
    answer: "［［旧作］］",
    selection: [],
  });
});

test("an approved target remains identifiable after its original cards rolled off screen", async () => {
  const previous = [
    history([{ id: "a" }]),
    ...Array.from({ length: 10 }, () => ({ role: "user", content: "more" })),
    { role: "assistant", content: "done", targets: ["b", "missing"] },
    { role: "user", content: "引き続き" },
  ];
  await turn({
    previous,
    complete: async ({ messages }) => {
      const bound = messages.find((m) => m.content.startsWith("done"));
      assert.ok(bound);
      assert.match(bound.content, /"id":"b"/);
      assert.match(bound.content, /ア10b/);
      assert.doesNotMatch(bound.content, /missing|ア10a|circleNote/);
      assert.ok(!("targets" in bound));
      return { content: "ok" };
    },
  });
});

test("a copied card object does not appear in a model answer", () => {
  const reply = parseReply(
    '两家均为 18 号。\n{"cards":[{"id":"private","name":"Lily"}]}\n[[cards:1]]',
  );
  assert.equal(reply.answer, "两家均为 18 号。");
  assert.deepEqual(reply.selection, [1]);
});
