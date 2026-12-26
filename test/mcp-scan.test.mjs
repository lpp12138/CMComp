import assert from "node:assert/strict";
import test from "node:test";
import { dispatchTool } from "../src/agent.js";

const candidate = {
  text: "C109 お品書き",
  menuUrl: "https://x.com/example/status/1234",
  images: [],
  confident: true,
  verified: true,
};
function workspace(ids, scan) {
  const patches = [];
  const t = {
    id: "sample",
    event: "C109",
    booths: ids.map((id) => ({
      id,
      name: "社团" + id,
      day: 1,
      space: "A01a",
      marked: true,
      circleNote: "private",
    })),
  };
  const current = structuredClone(t);
  const ctx = {
    t,
    scan,
    writable: true,
    async api(path, method, patch) {
      if (path === "team") return current;
      assert.equal(method, "PATCH");
      patches.push({ path, patch });
    },
    async load() {},
  };
  return {
    ctx,
    patches,
    current,
    run: (args = {}, signal) => dispatchTool("scan_menus", args, ctx, signal),
  };
}

test("scan preserves requested order and partial failures without trusting returned target IDs", async () => {
  const { run, patches } = workspace(
    ["a", "b", "c", "d", "other"],
    async (targets) => {
      assert.deepEqual(
        targets.map((b) => b.id),
        ["d", "a", "b", "c"],
      );
      return [
        { id: "other", candidates: [candidate] },
        { id: "c", candidates: [candidate] },
        { id: "a", status: "empty", candidates: [] },
        { id: "b", candidates: [candidate] },
        { id: "c", candidates: [candidate] },
      ];
    },
  );
  const result = await run({
    ids: ["d", "lost", "a", "a", "b", "c"],
    apply: true,
  });
  assert.deepEqual(
    result.results.map((r) => r.id),
    ["d", "lost", "a", "b", "c"],
  );
  assert.deepEqual(result.summary, {
    confident: 1,
    review: 0,
    empty: 1,
    incomplete: 3,
  });
  assert.equal(result.updated, 1);
  assert.deepEqual(result.updatedIds, ["b"]);
  assert.equal(result.total, 5);
  assert.equal(result.results[3].name, "社团b");
  assert.deepEqual(patches, [
    { path: "booths/b", patch: { menuUrl: candidate.menuUrl } },
  ]);
  assert.ok(!JSON.stringify(result).includes("private"));
});

test("scan checks full evidence and ambiguity before clipping the tool response", async () => {
  const cases = [
    [{ ...candidate, text: "C109 " + "品".repeat(310) + " C108" }],
    [{ ...candidate, evidence: "MENU 2日目" }],
    [{ ...candidate, verified: false }],
    [{ ...candidate, cachedAt: "yesterday" }],
    [{ ...candidate, images: ["data:text/plain,test"] }],
    [{ ...candidate, menuUrl: "https://secret@example.com" }],
    [candidate, {}, {}, candidate],
  ];
  const { run, patches } = workspace(
    cases.map((_, i) => String(i)),
    async (targets) => targets.map(({ id }) => ({ id, candidates: cases[id] })),
  );
  const { results, updated, summary } = await run({ apply: true });
  assert.equal(summary.review, cases.length);
  assert.equal(updated, 0);
  assert.deepEqual(patches, []);
  const post = results[0].candidates[0];
  assert.equal(post.text.length, 300);
  assert.equal(post.conflict, true);
  assert.deepEqual(post.editions, ["C109", "C108"]);
  assert.equal(results[1].candidates[0].conflict, true);
  assert.ok(!JSON.stringify(results).includes("secret"));
  assert.equal(results.at(-1).candidateCount, 4);
  assert.equal(results.at(-1).candidates.length, 3);
});

test("scan never writes after a refusal, cancellation, roster change or workspace switch", async () => {
  const { ctx, current, run, patches } = workspace(["a"], async () => [
    { id: "a", candidates: [candidate] },
  ]);
  ctx.approveMenus = async () => false;
  await assert.rejects(run({ apply: true }), /拒绝/);
  const controller = new AbortController();
  ctx.approveMenus = async () => controller.abort();
  await assert.rejects(run({ apply: true }, controller.signal), {
    name: "AbortError",
  });
  ctx.approveMenus = async () => {
    current.booths[0].space = "B03";
  };
  assert.equal((await run({ apply: true })).updated, 0);
  current.event = "C110";
  await assert.rejects(run({ apply: true }), /已切换/);
  assert.deepEqual(patches, []);
});

test("empty scope and stale IDs never expand into a whole-library scan", async () => {
  const { run, ctx } = workspace(["a"], () => assert.fail("unexpected scan"));
  await assert.rejects(run({ ids: [] }), /工具参数/);
  assert.equal((await run({ ids: ["bad"] })).summary.incomplete, 1);
  ctx.t.booths[0].marked = false;
  assert.equal((await run()).total, 0);
});

test("scan routes supported modes and rejects invalid scopes before calling a connector", async () => {
  const modes = [];
  const { run, ctx } = workspace(["a", "b"], async ([target], signal, mode) => {
    modes.push(mode);
    return [
      {
        id: target.id,
        status: "ready",
        candidates: [
          { ...candidate, classification: "matches", evidence: "MENU C109" },
        ],
        accounts: ["https://x.com/example"],
        coverage: { inspected: 1 },
        errors: [{ tool: "web_search", error: "private" }],
      },
    ];
  });
  const ids = ["a"];
  await assert.rejects(run({ ids, mode: "bad" }), /工具参数/);
  await assert.rejects(run({ ids, mode: "tools" }), /原生/);
  await assert.rejects(run({ ids, mode: "explore" }), /X Search/);
  await assert.rejects(run({ ids, mode: "name" }), /联网/);
  ctx.capabilities = { menuAgent: true, scan: true };
  await assert.rejects(run({ ids, mode: "tools" }), /模型/);
  ctx.modelSettings = () => ({
    base: "http://127.0.0.1/v1",
    model: "sample",
    searchMode: "xai",
  });
  for (const mode of ["explore", "tools"]) {
    await assert.rejects(run({ mode }), /一个/);
    await assert.rejects(run({ ids: ["a", "b"], mode }), /一个/);
  }
  for (const mode of ["name", "explore", "tools"])
    await assert.rejects(run({ ids, mode, apply: true }), /预览/);
  assert.deepEqual(modes, []);
  for (const mode of ["auto", "reader", "name", "explore", "tools"]) {
    const result = await run({ ids, mode });
    assert.equal(result.mode, mode);
    const row = result.results[0];
    assert.equal(row.coverage.inspected, 1);
    assert.deepEqual(row.failedTools, ["web_search"]);
    assert.equal(row.candidates[0].evidence, "MENU C109");
    assert.ok(!JSON.stringify(result).includes("private"));
  }
  assert.deepEqual(modes, ["auto", "reader", "name", "explore", "tools"]);
});

test("a shared account outside the requested batch still requires manual review", async () => {
  const { run, ctx, current, patches } = workspace(["a", "b"], async () => [
    { id: "a", candidates: [candidate] },
  ]);
  for (const t of [ctx.t, current]) {
    t.booths[0].socialUrl = "https://x.com/example";
    t.booths[1].socialUrl = "https://twitter.com/Example";
  }
  const result = await run({ ids: ["a"], apply: true });
  assert.equal(result.summary.review, 1);
  assert.equal(result.results[0].candidates[0].sharedAccount, true);
  assert.deepEqual(patches, []);
});

test("an account reassigned while approval is open cannot receive a stale write", async () => {
  const { run, ctx, current, patches } = workspace(["a", "b"], async () => [
    { id: "a", candidates: [candidate] },
  ]);
  for (const t of [ctx.t, current])
    t.booths[0].socialUrl = "https://x.com/example";
  ctx.approveMenus = async () => {
    current.booths[1].socialUrl = "https://x.com/example";
  };
  const result = await run({ ids: ["a"], apply: true });
  assert.deepEqual(result.updatedIds, []);
  assert.deepEqual(patches, []);
});
