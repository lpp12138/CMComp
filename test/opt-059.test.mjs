import test from "node:test";
import assert from "node:assert/strict";
import { runAgentTurn } from "../src/agentChat.js";
import { dispatchTool } from "../src/agent.js";

const card = (webId, name, space = "ア16a") => ({
  id: "c" + webId, webId, name, space, day: 2, favoriteColor: 0, marked: false,
});
const rows = [
  card("1", "Exclude"),
  card("2", "Hidden"),
  { ...card("2", "Hidden"), author: "Ｎ o" },
  card("3", "Alpha"),
  card("3", "Alpha", "ア １６ａ"),
  card("4", "Beta"),
  card("5", "Gamma"),
  card("6", "Delta"),
];
const args = { query: "demo", exclude: ["exclude", "no", "５"], limit: 2 };
const ctx = {
  t: { event: "C109", id: "personal", booths: [], items: [] },
  isLocal: true,
  capabilities: { catalog: true },
};

test("059 applies local exclusions and normalized placement dedup before import limit", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    assert.equal(url, "/api/agent/webcatalog");
    assert.deepEqual(JSON.parse(body), { action: "search", query: "demo", chat: true });
    return Response.json({ rows });
  });
  const imports = [];
  const result = await dispatchTool("web_catalog", { ...args, apply: true }, {
    ...ctx, writable: true, load: async () => {},
    api: async (path, method, data) => imports.push(data.rows),
  });
  assert.equal(result.matched, 3);
  assert.deepEqual(result.results.map(r => r.webId), ["3", "4"]);
  assert.deepEqual(imports, [[rows[3], rows[5]]]);
});

test("059 live chat honors low limit after excluding duplicate placements", async () => {
  const context = { ...ctx, searchOfficial: async () => ({ results: rows, total: rows.length }) };
  let result;
  await runAgentTurn({
    question: "查询第2天的社团 demo",
    getContext: () => context,
    signal: new AbortController().signal,
    report: () => {},
    complete: async ({ messages }) => {
      const reply = messages.find(m => m.role === "tool");
      if (!reply) return { tool_calls: [{
        id: "test", type: "function",
        function: { name: "web_catalog", arguments: JSON.stringify(args) },
      }] };
      result = JSON.parse(reply.content);
      return { content: "Alpha、Beta" };
    },
  });
  assert.equal(result.total, 3);
  assert.deepEqual(result.results.map(r => r.webId), ["3", "4"]);
});
