import assert from "node:assert/strict";
import { test } from "node:test";
import { menuFavorites } from "../src/chatMenuGroup.js";
import { findGroupMenus } from "../src/mcpMenus.js";

function context(n) {
  return {
    t: {
      id: "demo",
      event: "C109",
      booths: Array.from({ length: n }, (_, i) => ({
        name: "Sample " + i,
        id: "b" + i,
        day: 1,
        space: "ア01a",
        priority: 1,
        color: 4,
        marked: true,
        webId: String(i + 1),
      })),
    },
    scan: (rows) =>
      rows.map(({ id }) => ({ id, status: "empty", candidates: [] })),
  };
}

test("group pagination does not parse off-page accounts when there are no candidates", async () => {
  const ctx = context(6000);
  let unrelatedLookups = 0;
  for (const [i, b] of ctx.t.booths.entries()) {
    if (i % 15 === 0) continue;
    b.marked = false;
    Object.defineProperty(b, "socialUrl", {
      get() {
        unrelatedLookups++;
        return "https://x.com/notneeded";
      },
    });
  }
  const ids = [];
  let offset = 0;
  do {
    const page = await findGroupMenus({ offset, limit: 10 }, ctx);
    assert.equal(page.total, 400);
    ids.push(...page.results.map((r) => r.id));
    offset = page.nextOffset;
  } while (offset !== null);
  assert.deepEqual(
    ids,
    ctx.t.booths.filter((b) => b.marked).map((b) => b.id),
  );
  assert.equal(unrelatedLookups, 0);
});

test("cached group selection reacts to every scope field and in-place roster edits", async () => {
  const ctx = context(8);
  const booths = ctx.t.booths;
  const args = {
    source: "circle",
    missing: true,
    day: 1,
    color: 4,
    priority: 1,
    limit: 10,
  };
  const ids = async (filter) =>
    (await findGroupMenus({ limit: 10, ...filter }, ctx)).results.map(
      (b) => b.id,
    );
  const check = async (filter) =>
    assert.deepEqual(
      await ids(filter),
      menuFavorites(booths, filter).map((b) => b.id),
    );
  for (const update of [
    { day: 2 },
    { corporate: true },
    { space: "1001" },
    { webId: null },
    { color: 3 },
    { priority: 0 },
    { imageUrl: "blob:photo" },
    { marked: false },
  ]) {
    const original = { ...booths[3] };
    await check(args);
    Object.assign(booths[3], update);
    await check(args);
    booths[3] = original;
  }
  booths[2].webId = null;
  await check(args);
  booths[2].sourceId = "linked";
  await check(args);
  booths[2].id = "updated";
  await check(args);
  booths.reverse();
  await check(args);
  booths.pop();
  await check(args);
  for (const next of [{ day: 2 }, { color: 1 }, { source: "local" }, {}, args])
    await check(next);
});

test("equal-count substitutions outside the page invalidate an in-flight scan", async () => {
  const ctx = context(15);
  ctx.t.booths[14].marked = false;
  ctx.scan = () => {
    ctx.t.booths[12].marked = false;
    ctx.t.booths[14].marked = true;
    return [];
  };
  await assert.rejects(findGroupMenus({}, ctx), /重新查找/);
});

test(
  "timeout keeps successful rows and drops a stalled deferred retry",
  { timeout: 2000 },
  async (t) => {
    const timer = new AbortController();
    t.mock.method(AbortSignal, "timeout", () => timer.signal);
    const ctx = context(4);
    let calls = 0;
    ctx.scan = (rows) => {
      if (++calls === 1)
        return rows.map(({ id }, i) => ({
          id,
          status: i % 2 ? "deferred" : "empty",
        }));
      assert.deepEqual(
        rows.map((r) => r.id),
        ["b1", "b3"],
      );
      queueMicrotask(() => timer.abort());
      return new Promise(() => {});
    };
    const page = await findGroupMenus({}, ctx);
    assert.equal(calls, 2);
    assert.deepEqual(
      page.results.map((r) => r.status),
      ["empty", "timeout", "empty", "timeout"],
    );
    assert.deepEqual(page.totals, {
      empty: 2,
      incomplete: 2,
      review: 0,
      hit: 0,
    });
  },
);

test(
  "a hanging vision reader cannot hold a cancelled page or start new work",
  { timeout: 2000 },
  async () => {
    const ctx = context(10);
    const abort = new AbortController();
    ctx.menuWorkers = 2;
    ctx.capabilities = { scan: true, menuAgent: true };
    ctx.modelSettings = () => ({
      model: "demo",
      base: "https://example.org/v1",
    });
    const calls = [];
    ctx.scan = ([booth]) => {
      calls.push(booth.id);
      queueMicrotask(() => abort.abort());
      return new Promise(() => {});
    };
    await assert.rejects(findGroupMenus({ mode: "tools" }, ctx, abort.signal), {
      name: "AbortError",
    });
    assert.deepEqual(calls, ["b0", "b1"]);
  },
);
