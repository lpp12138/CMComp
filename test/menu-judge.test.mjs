import assert from "node:assert/strict";
import test from "node:test";
import { judgeMenus } from "../src/menuJudge.js";

const booths = [
  { id: "private-id", name: "花", space: "ア01", note: "private-note" },
  { id: "other", name: "雪", space: "イ02" },
];
const post = {
  text: "C109 お品書き https://example.org/private",
  date: "2026-12-01",
  menuUrl: "https://example.org/private",
  images: ["private-image"],
  confident: true,
  reason: "verified",
};
const rows = [
  { id: "private-id", status: "ready", candidates: [post] },
  {
    id: "other",
    status: "ready",
    candidates: [{ ...post, confident: false, reason: "review" }],
  },
];
const options = {
  base: "https://model.example",
  model: "model",
  key: "fixture",
  bridgeKey: "private-bridge",
};
const run = (request, signal, input = rows) =>
  judgeMenus(input, booths, "C109", options, signal, request);

test("one public-only chat selects original posts, preserving order and previous review requirements", async () => {
  const ctrl = new AbortController();
  let calls = 0;
  const result = await run(async (route, body, signal) => {
    calls++;
    assert.equal(route, "chat");
    assert.equal(signal, ctrl.signal);
    assert.doesNotMatch(JSON.stringify(body), /private|https:\/\/example\.org/);
    assert.deepEqual(JSON.parse(body.messages[1].content).candidates[0], {
      index: 1,
      name: "花",
      space: "ア01",
      date: "2026-12-01",
      text: "C109 お品書き",
    });
    return { text: "<think>ignore [9]</think>\n```json\n[1,2]\n```" };
  }, ctrl.signal);
  assert.equal(calls, 1);
  assert.deepEqual(result, rows);
  assert.notEqual(result[0].candidates[0], post);
  const [first] = await run(async () => ({ text: "[]" }));
  assert.equal(first.candidates[0].confident, false);
  assert.equal(first.candidates[0].reason, "AI 未确认是本届品书");
  assert.equal(post.confident, true);
});

test("failed or invalid approvals require manual review without losing candidates", async () => {
  for (const text of ["[0]", "[1,99]", "[1,1]", "[true]", "invalid", null]) {
    const result = await run(async () => {
      if (!text) throw Error("model unavailable");
      return { text };
    });
    for (const row of result) {
      const p = row.candidates[0];
      assert.equal(p.confident, false);
      assert.equal(
        p.reason,
        row.id === "other" ? "review" : "AI 未完成核对，请手动确认",
      );
      assert.equal(p.menuUrl, post.menuUrl);
    }
  }
});
test("one bounded batch, empty input and abort propagation", async () => {
  const result = await run(
    async (_, body) => {
      assert.equal(JSON.parse(body.messages[1].content).candidates.length, 24);
      return { text: "[1]" };
    },
    undefined,
    [{ id: "private-id", candidates: Array(26).fill(post) }],
  );
  assert.equal(result[0].candidates.length, 26);
  assert.equal(result[0].candidates[25].confident, false);
  assert.equal(result[0].candidates[0].confident, true);
  let called = false;
  assert.deepEqual(
    await run(
      () => {
        called = true;
      },
      undefined,
      [],
    ),
    [],
  );
  assert.equal(called, false);
  const ctrl = new AbortController();
  await assert.rejects(
    run(async () => {
      ctrl.abort();
      return { text: "[1]" };
    }, ctrl.signal),
    { name: "AbortError" },
  );
});

test("conflicting selections only downgrade their own booth", async () => {
  const input = [
    { ...rows[0], candidates: [post, post] },
    { ...rows[1], candidates: [post] },
  ];
  const result = await run(
    async () => ({ text: "analysis</thinking>[1,2,3]" }),
    undefined,
    input,
  );
  assert.deepEqual(
    result.flatMap((r) => r.candidates.map((c) => c.confident)),
    [false, false, true],
  );
});
