import assert from "node:assert/strict";
import test from "node:test";
import { dispatchTool } from "../src/agent.js";

function workspace(extra) {
  const patches = [];
  const ctx = {
    writable: true,
    t: {
      id: "team",
      event: "C109",
      me: { id: "member" },
      booths: ["a", "b"].map((id) => ({ id, name: id, marked: true })),
    },
    async scan(targets) {
      return targets.map(({ id }) => ({
        id,
        candidates: [
          {
            text: "C109 お品書き",
            menuUrl: "https://x.com/" + id + "/status/1234",
            images: [],
            confident: true,
            verified: true,
          },
        ],
        ...extra,
      }));
    },
    async api(path) {
      if (path === "team") return structuredClone(ctx.t);
      patches.push(path);
    },
    async load() {},
  };
  return {
    ctx,
    patches,
    run: () => dispatchTool("scan_menus", { apply: true }, ctx),
  };
}

test("partial scans keep matching posts for review without proposing writes", async () => {
  for (const extra of [
    { status: "ready", unread: ["https://x.com/other"] },
    { errors: [{ tool: "web_search" }] },
    { status: "ready", fallback: true },
  ]) {
    const { run, ctx, patches } = workspace(extra);
    ctx.approveMenus = () => assert.fail("unexpected approval");
    const result = await run();
    assert.equal(result.summary.review, 2);
    assert.equal(result.results[0].candidates.length, 1);
    assert.deepEqual(patches, []);
  }
});

test("a member switch during a batch blocks the next menu PATCH", async () => {
  const { run, ctx, patches } = workspace({});
  const api = ctx.api;
  ctx.api = async (path, ...args) => {
    const result = await api(path, ...args);
    if (path === "booths/a") ctx.t = { ...ctx.t, me: { id: "other" } };
    return result;
  };
  await assert.rejects(run(), /清单已切换/);
  assert.deepEqual(patches, ["booths/a"]);
});

test("each PATCH checks the current booth even after an in-place replacement", async () => {
  const { run, ctx, patches } = workspace({});
  const api = ctx.api;
  ctx.api = async (path, ...args) => {
    const result = await api(path, ...args);
    if (path === "booths/a")
      ctx.t.booths[1] = { ...ctx.t.booths[1], name: "changed" };
    return result;
  };
  await assert.rejects(run(), /摊位资料已变化/);
  assert.deepEqual(patches, ["booths/a"]);
});

test("a reordered roster still allows unchanged menu updates", async () => {
  const { run, ctx, patches } = workspace({});
  const api = ctx.api;
  ctx.api = async (path, ...args) => {
    const result = await api(path, ...args);
    if (path === "booths/a") ctx.t.booths.reverse();
    return result;
  };
  assert.equal((await run()).updated, 2);
  assert.deepEqual(patches, ["booths/a", "booths/b"]);
});

test("control characters are rejected before URL parsing can discard them", async () => {
  const bad = "https://x.com/a/status/12\n34";
  const { run, patches } = workspace({
    accounts: [bad],
    candidates: [
      { menuUrl: bad, images: [bad], confident: true, verified: true },
    ],
  });
  const result = await run();
  assert.equal(result.summary.review, 2);
  assert.ok(!JSON.stringify(result).includes(JSON.stringify(bad)));
  assert.deepEqual(patches, []);
});
