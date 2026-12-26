import assert from "node:assert/strict";
import test from "node:test";
import { applyMenus, dispatchTool } from "../src/agent.js";
import { dispatchMcp } from "../src/mcpDispatch.js";
import { tools } from "../agent/tools.js";
import { menuScope } from "../src/chatMenuGroup.js";
import { resolveSpace } from "../src/layout.js";

function roster(size) {
  let reads = 0;
  const booths = Array.from({ length: size }, (_, i) => ({
    get id() {
      reads++;
      return String(i);
    },
    progress: i % 2 ? "queued" : "bought",
    progressNote: "note-" + i,
    marked: true,
  }));
  const items = booths.map((b, i) => ({
    boothId: String(size - i - 1),
    name: "商品 " + i,
  }));
  return { t: { booths, items }, reads: () => reads };
}

test("bulk item lookup stays linear and preserves first match, order and orphan progress", async () => {
  const ctx = roster(10000);
  ctx.t.booths.push({ id: "9999", progress: "other" });
  ctx.t.items.push({ boothId: "deleted", name: "orphan" });
  const all = await dispatchMcp("list_items", {}, ctx);
  assert.equal(all.length, 10001);
  assert.ok(ctx.reads() <= 20100);
  for (const [i, row] of all.slice(0, -1).entries()) {
    assert.equal(row.progressNote, "note-" + (9999 - i));
    assert.equal(row.progress, i % 2 ? "bought" : "queued");
  }
  assert.equal(all.at(-1).progress, "pending");
  assert.deepEqual(await dispatchTool("list_items", {}, ctx), all);
  assert.ok(
    !tools.find((t) => t.name === "list_items").inputSchema.properties.limit,
  );
});

test("pagination limits UTF-8 bytes, filters before slicing and resumes without duplicates", async () => {
  const ctx = roster(2);
  ctx.t.items = Array.from({ length: 90 }, (_, i) => ({
    boothId: String(i % 2),
    name: "品".repeat(9000) + i,
  }));
  const joined = [];
  let offset = 0;
  do {
    const page = await dispatchMcp(
      "list_items",
      { boothId: "1", offset, limit: 30 },
      ctx,
    );
    assert.equal(page.total, 45);
    assert.equal(page.offset, offset);
    assert.ok(page.results.length > 0 && page.results.length < 30);
    assert.ok(Buffer.byteLength(JSON.stringify(page)) < 256 * 1024);
    joined.push(...page.results);
    offset = page.nextOffset;
  } while (offset !== null);
  assert.deepEqual(
    joined,
    await dispatchMcp("list_items", { boothId: "1" }, ctx),
  );
  assert.deepEqual(
    (await dispatchMcp("list_items", { offset: 100 }, ctx)).results,
    [],
  );
  for (const args of [{ offset: -1 }, { limit: 101 }, { limit: 0 }])
    await assert.rejects(dispatchMcp("list_items", args, ctx));
  ctx.t.items[0].name = "品".repeat(90000);
  await assert.rejects(dispatchMcp("list_items", { limit: 1 }, ctx), /单条/);
});

test("batch menu updates do not rescan the entire roster per row or write to stale positions", async () => {
  const ctx = roster(10000);
  const current = { booths: ctx.t.booths.slice() };
  const rows = ctx.t.items
    .slice(0, 400)
    .map((i) => ({
      id: i.boothId,
      menuUrl: "https://example.org/" + i.boothId,
    }));
  const writes = [];
  let loads = 0;
  ctx.api = async (path, method, body) => {
    if (path === "team") return current;
    assert.equal(method, "PATCH");
    assert.equal(body.menuUrl, "https://example.org/" + path.slice(7));
    writes.push(path);
    if (writes.length === 1)
      current.booths[9998] = { id: "replacement", marked: true };
  };
  ctx.load = async () => loads++;
  const updated = await applyMenus(rows, ctx);
  assert.equal(updated, 399);
  assert.equal(loads, 1);
  assert.ok(!writes.includes("booths/9998"));
  assert.ok(ctx.reads() < 24000);
});

test("fast menu counts match placement resolution including corporate and full-width labels", () => {
  const booths = [
    "ア12a",
    "A15ab",
    "あ88b",
    "Ａ０１ａ",
    "東A-01a",
    "1234",
    "西３４ １１０１",
    "企業 １１１１",
    "南34館 2121",
    "",
  ].flatMap((space, i) => [
    {
      space,
      day: (i % 3) + 1,
      marked: true,
      webId: "a",
      priority: 1,
      color: 3,
    },
    { space, day: 2, marked: false },
    { space, day: 1, marked: true, corporate: true },
  ]);
  const total = booths.filter(
    (b) => b.marked && !b.corporate && !resolveSpace(b.space, b.day)?.corporate,
  ).length;
  assert.deepEqual(menuScope(booths), {
    total,
    circle: total,
    colors: { 3: total },
    priority: total,
    missing: total,
  });
});
