import { test } from "node:test";
import assert from "node:assert/strict";
import { runAgentTurn } from "../src/agentChat.js";

test("assistant names only enabled scan, directory and favorite tools", async () => {
  for (let mask = 0; mask < 32; mask++) {
    const [catalog, scan, isLocal, viewGit, readOnly] = [1, 2, 4, 8, 16].map(
      (bit) => Boolean(mask & bit),
    );
    const ctx = {
      t: { id: "mock", event: "C109", booths: [], items: [] },
      capabilities: { catalog, scan },
      isLocal,
      viewGit,
    };
    let inspected = false;
    await runAgentTurn({
      question: readOnly ? "只查询收藏状态" : "查看收藏状态",
      getContext: () => ctx,
      signal: new AbortController().signal,
      complete: async ({ messages, tools }) => {
        inspected = true;
        const names = new Set(tools.map((tool) => tool.function.name));
        for (const name of [
          "scan_menus",
          "web_catalog",
          "edit_favorite",
          "set_mark",
          "set_favorites",
        ]) {
          assert.equal(
            messages[0].content.includes(name),
            names.has(name),
            name + " mask=" + mask,
          );
        }
        return { content: "暂无信息" };
      },
    });
    assert.ok(inspected);
  }
});

test("web-only preference lookup hides temporarily unavailable tools", async () => {
  const ctx = {
    t: { id: "mock", event: "C109", booths: [], items: [] },
    capabilities: { catalog: true, scan: true, menuAgent: true, webSearch: true },
    isLocal: true,
  };
  let inspected = false;
  await runAgentTurn({
    question: "根据收藏推荐",
    analyzeStars: true,
    getContext: () => ctx,
    signal: new AbortController().signal,
    complete: async ({ messages, tools }) => {
      inspected = true;
      assert.deepEqual(tools.map((tool) => tool.function.name), ["web_search"]);
      assert.match(messages[0].content, /web_search/);
      assert.doesNotMatch(
        messages[0].content,
        /web_catalog|get_circle|scan_menus|find_group_menus|read_menu_image|set_mark|set_favorites|edit_favorite|search_circles|recommend_circles/,
      );
      return { content: "暂无信息" };
    },
  });
  assert.ok(inspected);
});

test("final response keeps discovery rules without advertising exhausted tools", async () => {
  const ctx = {
    t: {
      id: "mock",
      event: "C109",
      booths: [{ id: "a", name: "A", day: 1, hall: "東1", space: "A01a" }],
      items: [],
    },
    capabilities: { catalog: true, scan: true, menuAgent: true },
    isLocal: true,
  };
  let calls = 0;
  let finalized = false;
  await runAgentTurn({
    question: "查询社团 A",
    getContext: () => ctx,
    signal: new AbortController().signal,
    complete: async ({ messages, tools }) => {
      if (!tools.length) {
        finalized = true;
        assert.match(messages[0].content, /禁止用浏览缓存/);
        assert.doesNotMatch(messages[0].content, /[a-z]+_[a-z]+/);
        return { content: "暂无信息" };
      }
      assert.match(messages[0].content, /get_circle/);
      return {
        tool_calls: [{
          id: String(++calls),
          type: "function",
          function: { name: "get_circle", arguments: JSON.stringify({ id: "a" }) },
        }],
      };
    },
  });
  assert.equal(calls, 3);
  assert.ok(finalized);
});
