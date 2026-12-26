import test from "node:test";
import assert from "node:assert/strict";
import { runMenuGroup } from "../src/chatMenuGroup.js";
import { findGroupMenus } from "../src/mcpMenus.js";

function fixture() {
  const booths = ["ame", "yuki"].map((id, i) => ({
    id,
    name: id,
    marked: true,
    day: 1,
    space: "ア0" + (i + 1) + "a",
    socialUrl: "https://x.com/" + id,
  }));
  return {
    t: { id: "personal", event: "C109", booths },
    capabilities: { scan: true, menuAgent: true },
    modelSettings: () => ({ base: "https://example.org/v1", model: "fixture" }),
    scan([{ id }]) {
      const candidate = {
        menuUrl: "https://x.com/" + id + "/status/42",
        images: ["https://pbs.twimg.com/media/" + id],
        classification: "matches",
        text: "C109 お品書き",
        evidence: "MENU | C109 | 価格表",
      };
      return [{ id, status: "ready", candidates: [candidate] }];
    },
  };
}

test("restoring a favorite during approval cannot add an unseen write", async () => {
  const ctx = fixture();
  const writes = [];
  ctx.api = async (path) => {
    if (path === "team") return ctx.t;
    writes.push(path);
  };
  ctx.load = async () => {};
  const first = ctx.t.booths[0];
  await runMenuGroup(
    { allMarked: true, apply: true },
    {
      current: () => ctx,
      signal: new AbortController().signal,
      onPhase: () => {},
      onMenus({ results }) {
        if (results.length === 1) first.marked = false;
      },
      approve({ args }) {
        assert.deepEqual(
          args.changes.map((c) => c.id),
          ["yuki"],
        );
        first.marked = true;
        return true;
      },
    },
  );
  assert.deepEqual(writes, ["booths/yuki"]);
});

test("vision requires one original image even if URL filtering leaves one", async () => {
  const ctx = fixture();
  const scan = ctx.scan;
  ctx.scan = (rows) => {
    const [row] = scan(rows);
    if (row.id === "ame")
      row.candidates[0].images.unshift(
        "https://example.org/" + "x".repeat(2048),
      );
    return [row];
  };
  const { results } = await findGroupMenus({ mode: "tools" }, ctx);
  assert.deepEqual(
    results.map((row) => row.state),
    ["review", "hit"],
  );
});

test("late second match and partial coverage veto a group hit", async () => {
  for (const mode of ["tools", "reader"]) {
    const ctx = fixture();
    const scan = ctx.scan;
    ctx.scan = (rows) =>
      rows.map((b) => {
        const [row] = scan([b]);
        const hit = { ...row.candidates[0], confident: true };
        const other = { ...hit, classification: "unknown", confident: false };
        row.candidates = [...Array(20000).fill(other), hit];
        if (b.id === "ame")
          row.candidates.push({ ...hit, menuUrl: hit.menuUrl + "2" });
        else row.fallback = true;
        return row;
      });
    const { results } = await findGroupMenus({ mode }, ctx);
    assert.deepEqual(
      results.map((r) => r.state),
      ["review", "review"],
    );
    assert.deepEqual(
      results.map((r) => r.candidateCount),
      [20002, 20001],
    );
    assert.equal(results[0].candidates.length, 3);
    assert.equal(results[0].candidates[1].classification, "matches");
  }
});
