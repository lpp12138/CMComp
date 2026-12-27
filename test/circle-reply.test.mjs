import test from "node:test";
import assert from "node:assert/strict";
import { circleTranscript } from "../src/circleReply.js";

const user = { role: "user", content: "给我整点我没标记过的兽耳娘本子推荐" };
const answer = {
  role: "assistant",
  content: `结论：有两条新刊线索，另两家只确认了题材。

1. **月白** 新刊『白狐』，发售时间待核实。
2. **こむぎ（麦）** 猫耳插画集，摊位待确认。
3. **けもの屋** 擅长画长耳兔，尚未公布当届品目。
4. **あおい** 只有往届插画集。
   本届还没看到新刊公告。`,
};
const step = {
  role: "step",
  matches: [{ id: 4 }, { id: 3 }],
  leads: [
    { name: "月白", url: "https://example.org/post" },
    { name: "こむぎ" },
  ],
};
const index = new Map([
  [3, { name: "けもの屋" }],
  [4, { name: "あおい" }],
]);

test("mixed replies bind commentary by name, keep qualifiers and do not rewrite model history", () => {
  const raw = structuredClone([user, answer, step]);
  const [, summary, cards] = circleTranscript(raw, index);
  assert.equal(summary.content, "有两条新刊线索，另两家只确认了题材。");
  assert.deepEqual(
    cards.matches.map((r) => r.note),
    [
      "只有往届插画集。\n本届还没看到新刊公告。",
      "擅长画长耳兔，尚未公布当届品目。",
    ],
  );
  assert.equal(cards.leads[0].url, step.leads[0].url);
  assert.equal(cards.leads[1].note, "（麦）猫耳插画集，摊位待确认。");
  assert.equal(cards.original, undefined);
  assert.deepEqual(raw, [user, answer, step]);
});
test("restored model text remains read-only and unverified", () => {
  const cards = circleTranscript([user, answer], index).at(-1);
  assert.equal(cards.pending.length, 4);
  assert.ok(cards.pending.every((r) => !r.id && !r.url));
  assert.equal(cards.matches.length, 0);
});
test("unrelated instructions remain prose, plain names also receive comments", () => {
  const text = [
    { role: "user", content: "怎么配置？" },
    { role: "assistant", content: "1. **设置**\n2. **连接**" },
  ];
  assert.deepEqual(circleTranscript(text, index), text);
  const lines = circleTranscript(
    [
      user,
      {
        role: "assistant",
        content: "けもの屋：适合喜欢兔耳的人。\nあおい — 画风偏清淡。",
      },
      step,
    ],
    index,
  );
  assert.equal(lines[1].matches[0].note, "画风偏清淡。");
});
test("same-name entries and filtered-out circles cannot pick up another card's review", () => {
  const result = {
    role: "step",
    matches: [{ id: 3 }, { id: 5, directory: { name: "けもの屋" } }],
  };
  const cards = circleTranscript([user, answer, result], index).at(-1);
  assert.equal(cards.original, answer.content);
  assert.deepEqual(cards.pending, []);
  assert.deepEqual(cards.matches, result.matches);
});

test("strip only an exact repeated desk, preserve warnings and conflicting days", () => {
  const result = {
    role: "step",
    matches: [
      {
        id: 4,
        directory: { name: "あおい", day: 2, hall: "东1", space: "ア16ab" },
      },
    ],
  };
  for (const [place, expected] of [
    ["2日目 東1ア16ab", "夏日画集。"],
    ["1日目 東1ア16ab", "（1日目 東1ア16ab）夏日画集。"],
    ["待核实", "（待核实）夏日画集。"],
  ]) {
    const line = {
      role: "assistant",
      content: "1. **あおい**（" + place + "）夏日画集。",
    };
    assert.equal(
      circleTranscript([user, line, result], index).at(-1).matches[0].note,
      expected,
    );
  }
});

test("additional results keep their own notes when expanded", () => {
  const line = {
    role: "assistant",
    content: "あおい：淡彩画集。\nけもの屋：兔耳主题。",
  };
  const result = {
    role: "step",
    matches: [{ id: 3 }],
    moreMatches: [{ id: 4 }],
  };
  const cards = circleTranscript([user, line, result], index).at(-1);
  assert.equal(cards.matches[0].note, "兔耳主题。");
  assert.equal(cards.moreMatches[0].note, "淡彩画集。");
});

test("unrecognized paragraphs never inherit a previous card or its actions", () => {
  for (const other of [
    "**未知社团** 油画。",
    "未知社团：油画。",
    "  未知社团：油画。",
    "2. 未知社团 油画。",
    "\n  未知社团 油画。",
    "未知社团 油画。",
  ]) {
    const content = `**あおい（仅往届）** 淡彩。\n${other}\n  未确认。\nけもの屋：兔耳。`;
    const cards = circleTranscript(
      [user, { role: "assistant", content }, step],
      index,
    ).at(-1);
    assert.equal(cards.matches[0].note, "（仅往届）淡彩。");
    assert.equal(cards.matches[1].note, "兔耳。");
    assert.match(cards.unmatched, /未知社团.*油画。\s+未确认。/);
    assert.equal(cards.original, content);
    assert.deepEqual(cards.pending, []);
  }
});

test("unmatched long answers cannot be assigned just because there is one card", () => {
  const content = "**未知社团** " + "往届画集。".repeat(30);
  const cards = circleTranscript(
    [
      user,
      { role: "assistant", content },
      { role: "step", matches: [{ id: 4 }] },
    ],
    index,
  ).at(-1);
  assert.equal(cards.matches[0].note, undefined);
  assert.equal(cards.original, content);
  assert.match(cards.unmatched, /未知社团/);
});

test("parenthesized names take precedence and ambiguous matches stay separate", () => {
  const directory = { name: "あおい(別館)" };
  const line = { role: "assistant", content: "**あおい(別館)** 油画。" };
  const matches = [{ id: 4 }, { id: 7, directory }];
  const render = () =>
    circleTranscript([user, line, { role: "step", matches }], index).at(-1);
  assert.equal(render().matches[1].note, "油画。");
  matches.push({ id: 8, directory });
  assert.deepEqual(render().matches, matches);
  assert.equal(render().original, line.content);
});
