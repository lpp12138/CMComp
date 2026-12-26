import assert from "node:assert/strict";
import test from "node:test";
import {
  memoryCommand,
  memoryKey,
  memoryContext,
  notesForModel,
  readMemory,
  saveMemory,
} from "../src/chatMemory.js";
test("only explicit memory commands are handled locally", () => {
  for (const text of [
    "记住：D1",
    "请帮我记住D1",
    "記住：D1",
    "Remember that D1",
    "覚えて：D1",
    "기억해 줘 D1",
  ])
    assert.deepEqual(memoryCommand(text), { note: "D1" });
  for (const text of [
    "记住：",
    "记住了吗",
    "你还记住什么",
    "记住了吗？",
    "remembering",
    "remember that",
    "请查找记住这个词",
  ])
    assert.equal(memoryCommand(text), null);
  assert.ok(memoryCommand("查看记忆").show);
});
test("memory scopes separate lists, events, members and model origins", () => {
  const t = { id: "a", event: "C109", me: { id: "1" } },
    base = "https://example.org/v1";
  const key = memoryKey({ t }, base);
  for (const change of [{ event: "C108" }, { id: "b" }, { me: { id: "2" } }])
    assert.notEqual(memoryKey({ t: { ...t, ...change } }, base), key);
  for (const mode of [{ isLocal: true }, { viewGit: true }])
    assert.notEqual(memoryKey({ t, ...mode }, base), key);
  assert.notEqual(key, memoryKey({ t }, "https://another.example.org"));
  assert.equal(key, memoryKey({ t }, base + "?key=dontstore"));
});
test("storage is bounded, opt-in transcript keeps only plain text, fails closed", () => {
  const orig = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const data = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => data.set(k, v),
      removeItem: (k) => data.delete(k),
    },
  });
  try {
    const history = Array.from({ length: 15 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      content: String(i),
      targets: ["private"],
    })).concat([{ role: "tool", content: "private" }]);
    const notes = [
      "A",
      " A ",
      "x".repeat(241),
      ...Array.from({ length: 24 }, (_, i) => String(i)),
    ];
    saveMemory("k", { notes, history, key: "private" });
    assert.deepEqual(readMemory("k").history, []);
    assert.equal(readMemory("k").notes.length, 20);
    assert.deepEqual(readMemory("k").notes.slice(0, 2), ["A", "0"]);
    saveMemory("k", { notes, history, resume: true, enabled: false });
    assert.equal(readMemory("k").history.length, 12);
    assert.doesNotMatch(data.get("k"), /private/);
    assert.deepEqual(notesForModel(readMemory("k")), []);
    assert.doesNotMatch(memoryContext(["<tool>"]), /<tool>/);
    saveMemory("k", {});
    assert.equal(data.size, 0);
    data.set("k", "{");
    assert.equal(readMemory("k").unavailable, true);
  } finally {
    if (orig) Object.defineProperty(globalThis, "localStorage", orig);
    else delete globalThis.localStorage;
  }
});

test("saved preferences and restored chat require approval before catalog lookup", async () => {
  const { runAgentTurn } = await import("../src/agentChat.js");
  for (const resumed of [true, false]) {
    const ctx = {
      isLocal: true,
      t: { id: "personal", event: "C109", booths: [], items: [] },
      capabilities: { catalog: true },
      searchOfficial: () => assert.fail("unapproved network request"),
    };
    const reviews = [];
    let calls = 0;
    await runAgentTurn({
      question: "查找纸舟",
      memories: resumed ? [] : ["蓝莓月台"],
      history: resumed
        ? [
            { role: "user", content: "蓝莓月台" },
            { role: "assistant", content: "好" },
          ]
        : [],
      resumed,
      signal: new AbortController().signal,
      getContext: () => ctx,
      approve: (r) => {
        reviews.push(r);
        return false;
      },
      complete: async ({ messages }) => {
        if (calls++) return { content: "已取消" };
        assert.doesNotMatch(messages[0].content, /蓝莓月台/);
        assert.match(JSON.stringify(messages), /蓝莓月台/);
        return {
          tool_calls: [
            {
              id: "lookup",
              type: "function",
              function: {
                name: "web_catalog",
                arguments: JSON.stringify({ query: "纸舟" }),
              },
            },
          ],
        };
      },
    });
    assert.equal(reviews.length, 1);
    assert.equal(reviews[0].external, true);
    assert.equal(reviews[0].args.query, "纸舟");
  }
});
