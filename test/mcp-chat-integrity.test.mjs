import { test } from "node:test";
import assert from "node:assert/strict";
import { runAgentTurn } from "../src/agentChat.js";

test("chat scan rechecks later targets on a refreshed workspace object", async () => {
  const booths = ["first", "second"].map((id) => ({
    id,
    name: id,
    space: "ア01a",
    day: 1,
    marked: true,
  }));
  const writes = [];
  let current = {
    isLocal: true,
    viewGit: false,
    t: { id: "personal", event: "C109", name: "demo", booths, items: [] },
    capabilities: { scan: true },
    scan: async () =>
      booths.map(({ id }) => ({
        id,
        candidates: [
          {
            confident: true,
            menuUrl: "https://example.org/" + id,
            images: [],
            text: "C109 お品書き",
          },
        ],
      })),
    load: async () => {},
    api: async (path) => {
      if (path === "team") return current.t;
      writes.push(path);
      current = {
        ...current,
        t: {
          ...current.t,
          booths: [
            booths[0],
            { ...booths[1], menuUrl: "https://example.org/manual" },
          ],
        },
      };
    },
  };
  let called = false;
  await runAgentTurn({
    question: "查找并保存品书",
    getContext: () => current,
    signal: new AbortController().signal,
    approve: async () => true,
    complete: async () => {
      if (called) return { content: "收到" };
      called = true;
      return {
        content: null,
        tool_calls: [
          {
            id: "scan",
            type: "function",
            function: {
              name: "scan_menus",
              arguments: JSON.stringify({
                ids: ["first", "second"],
                apply: true,
              }),
            },
          },
        ],
      };
    },
  });
  assert.deepEqual(writes, ["booths/first"]);
});
