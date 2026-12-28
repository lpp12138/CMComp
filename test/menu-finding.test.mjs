import test from "node:test";
import assert from "node:assert/strict";
import { menuFinding } from "../src/menuFinding.js";
import {
  runMenuGroup,
  menuTotals,
  groupSummary,
} from "../src/chatMenuGroup.js";
import { findGroupMenus } from "../src/mcpMenus.js";
import { runMenuScan } from "../src/mcpScan.js";

const booth = {
  id: "a",
  name: "雪の庭",
  marked: true,
  socialUrl: "https://x.com/yuki",
  day: 1,
  hall: "西1",
  space: "め28a",
};
const post = {
  text: "【C109お品書き】12月29日 西め28a",
  classification: "review",
  images: ["https://pbs.twimg.com/media/page"],
  menuUrl: "https://x.com/yuki/status/123",
  evidence: "OTHER | C109、雪の庭、西め28a | 新刊 A4/30P/フルカラー、¥1,000",
  confident: false,
};
const finding = (props, target = booth) =>
  menuFinding({ ...post, ...props }, target, "C109");

test("an explicit author menu can resolve a single-title flyer or a missing image label", () => {
  assert.equal(finding({}), "post");
  assert.equal(finding({ evidence: "**MENU** | ? | 价格表" }), "post");
  assert.equal(finding({}, { ...booth, socialUrl: "" }), "post");
  assert.equal(
    finding({ evidence: "MENU | ? | 价格表" }, { ...booth, socialUrl: "" }),
    undefined,
  );
  assert.equal(
    finding({
      classification: "matches",
      evidence: "MENU | C109",
      text: "どうぞ！",
    }),
    "image",
  );
});

test("ambiguous authors, previews, irrelevant pictures and edition or placement conflicts still require review", () => {
  for (const diff of [
    { cachedAt: 1 },
    { verified: false },
    { images: [] },
    { evidence: "OTHER | C109 | 封面" },
    { evidence: "OTHER | C109 | 500円" },
    { text: "C109 新刊" },
    { text: "C109 お品書きは後日" },
    { text: "C109 お品書き 準備中" },
    { text: "C108 お品書き" },
    { text: "C109 お品書き 12/30" },
    { evidence: "MENU | C109 DAY-2" },
    { evidence: "MENU | C109 西め28b" },
    { evidence: "MENU | C109 2日目" },
    { evidence: "MENU | C108" },
    { menuUrl: "https://x.com/i/status/42" },
    { images: ["https://example.org/image.jpg"] },
    { menuUrl: "https://x.com/else/status/10", evidence: "MENU | ? | 价格表" },
  ])
    assert.equal(finding(diff), undefined, JSON.stringify(diff));
  assert.equal(
    menuFinding(post, booth, "C109", new Set(["x/yuki"])),
    undefined,
  );
});

function workspace(candidates, extra = {}) {
  return {
    isLocal: true,
    t: { id: "t", event: "C109", booths: [booth] },
    capabilities: { menuAgent: true, scan: true },
    modelSettings: () => ({ base: "https://example.org/v1", model: "fixture" }),
    scan: async () => [{ id: "a", status: "ready", candidates, ...extra }],
    api: assert.fail,
  };
}

test("single, group and chat previews recognize multiple pages even if a secondary search failed, without enabling writes", async () => {
  const pages = [
    post,
    {
      ...post,
      menuUrl: "https://x.com/yuki/status/124",
      images: ["https://pbs.twimg.com/media/next"],
      evidence: "MENU | C109 | 価格表②",
      classification: "matches",
    },
  ];
  const ctx = workspace(pages, {
    errors: [{ tool: "web_search", error: "blocked" }],
    unread: ["https://x.com/other"],
  });
  const one = await runMenuScan(
    { ids: ["a"], mode: "tools" },
    ctx,
    undefined,
    assert.fail,
  );
  assert.equal(one.summary.confident, 1);
  assert.equal(one.updated, 0);
  assert.deepEqual(
    one.results[0].candidates.map((c) => c.finding),
    ["post", "image"],
  );
  assert.deepEqual(one.results[0].failedTools, ["web_search"]);
  const group = await findGroupMenus({ mode: "tools" }, ctx);
  assert.equal(group.totals.hit, 1);
  assert.equal(group.results[0].candidates.length, 2);
  const chat = await runMenuGroup(
    { allMarked: true },
    {
      current: () => ctx,
      signal: new AbortController().signal,
      approve: assert.fail,
      onPhase() {},
    },
  );
  assert.equal(menuTotals(chat.results).hit, 1);
  assert.match(groupSummary(chat), /命中 1/);
  assert.equal(chat.results[0].candidates[0].classification, "matches");
  assert.equal(post.classification, "review");
  const only = workspace([post]);
  const update = await runMenuGroup(
    { allMarked: true, apply: true },
    {
      current: () => only,
      signal: new AbortController().signal,
      approve: assert.fail,
      onPhase() {},
    },
  );
  assert.equal(update.updated, 0);
  assert.equal(menuTotals(update.results).hit, 1);
});

test("reader evidence can resolve a verified name and desk without granting write confidence", async () => {
  const ctx = workspace([
    {
      ...post,
      classification: undefined,
      verified: true,
      text: "雪の庭 西め28a C109 お品書き",
      evidence: undefined,
    },
  ]);
  const { results } = await findGroupMenus({}, ctx);
  assert.equal(results[0].state, "hit");
  assert.equal(results[0].candidates[0].confident, false);
  assert.equal(
    (
      await runMenuScan(
        { ids: ["a"], apply: true },
        ctx,
        undefined,
        assert.fail,
      )
    ).updated,
    0,
  );
});

test("an explicitly labeled backlist item does not turn the new menu into a mixed event", async () => {
  const current = {
    ...post,
    text: "どうぞ！",
    evidence: "MENU | C109 DAY-1（含 C108 既刊）| 价格表",
  };
  assert.equal(finding(current), "image");
  const ctx = workspace([current]);
  const page = await findGroupMenus({ mode: "tools" }, ctx);
  assert.equal(page.totals.hit, 1);
  assert.equal(page.results[0].candidates[0].conflict, false);
  assert.equal(page.results[0].candidates[0].evidence, current.evidence);
  assert.equal(
    finding({ ...current, evidence: "MENU | C108 既刊" }),
    undefined,
  );
  assert.equal(
    finding({ ...current, evidence: "MENU | C109 C108" }),
    undefined,
  );
  assert.equal(
    finding({ ...current, evidence: "MENU | C109 DAY-3" }),
    undefined,
  );
  assert.equal(finding({ ...current, text: "C109 お品書きは後日" }), undefined);
});

test("a positive visual reading does not override a negative caption or an account shared outside the page", async () => {
  const evidence = "MENU | C109 | 価格表";
  for (const text of [
    "C109 お品書きはありません",
    "C109 お品書きは作っていません",
    "C109 お品書きは明日",
    "C109 お品書きは後日",
  ]) {
    assert.equal(finding({ text, evidence }), undefined, text);
  }
  const ctx = workspace([{ ...post, evidence }]);
  const profileUrls = ["https://x.com/another"];
  ctx.t.booths.push({ id: "b", profileUrls });
  assert.equal((await findGroupMenus({ mode: "tools" }, ctx)).totals.hit, 1);
  profileUrls[0] = booth.socialUrl;
  assert.equal((await findGroupMenus({ mode: "tools" }, ctx)).totals.review, 1);
});
