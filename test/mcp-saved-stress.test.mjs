import assert from "node:assert/strict";
import test from "node:test";
import { listBooths } from "../src/library.js";
import { publicLink } from "../src/mcpLinks.js";
import { listSavedMenus } from "../src/mcpSaved.js";
import { savedTool } from "../agent/mcpSaved.js";
import { valid } from "../agent/tools.js";

const menuUrl = "https://x.com/demo/status/123";
const context = (booths, items = []) => ({
  t: { event: "C109", booths, items },
  isLocal: true,
});

test("saved menu IDs near the end do not scan or index the entire 35k roster", () => {
  let visited = 0;
  const booths = Array.from({ length: 35000 }, (_, index) => ({
    get id() {
      visited++;
      return String(index);
    },
    catalog: true,
    marked: true,
    menuUrl,
  }));
  const ctx = context(booths);
  const ids = Array.from({ length: 100 }, (_, i) => String(34999 - i));
  const result = listSavedMenus({ ids, offset: 80, limit: 30 }, ctx);
  assert.equal(result.total, 100);
  assert.deepEqual(
    result.results.map((b) => b.id),
    ids.slice(80),
  );
  assert.equal(result.nextOffset, null);
  // Check work directly rather than enforcing a machine-specific time limit.
  assert.ok(visited < 500, "unrelated records were indexed");
});

test("personal catalog and orders update between calls even for reused IDs", () => {
  const ctx = context([
    { id: "a", name: "first", marked: true, menuUrl },
    { id: "b", official: true, menuUrl },
    { id: "a", name: "second", catalog: true, menuUrl },
  ]);
  const args = { ids: ["b", "a", "a", "unknown", "unknown"] };
  const before = listSavedMenus(args, ctx);
  assert.deepEqual(before.unknownIds, ["b", "unknown"]);
  assert.equal(before.results[0].name, "first");
  ctx.t.items.push({ boothId: "b" });
  ctx.t.booths[2].personalEntry = true;
  const after = listSavedMenus(args, ctx);
  assert.deepEqual(after.unknownIds, ["unknown"]);
  assert.deepEqual(
    after.results.map((b) => b.id),
    ["b", "a"],
  );
  assert.equal(after.results[1].name, "second");
  ctx.t.items.length = 0;
  ctx.t.booths[2].personalEntry = false;
  assert.deepEqual(listSavedMenus(args, ctx), before);
});

test("saved menu pagination matches a full library scan across intersecting filters", () => {
  const ctx = context(
    Array.from({ length: 1200 }, (_, i) => ({
      id: String(i),
      day: (i % 3) + 1,
      color: (i % 9) + 1,
      marked: i % 5 === 0,
      priority: i % 2,
      catalog: i % 4 === 1,
      manualCatalog: i % 11 === 0,
      note: i % 13 === 0 ? "mine" : "",
      menuUrl: i % 3 === 0 ? menuUrl : undefined,
      photoId: i % 7 === 0 ? "private" : undefined,
      imageUrl:
        i % 8 === 0 ? "https://pbs.twimg.com/media/test.jpg" : undefined,
    })),
    Array.from({ length: 100 }, (_, i) => ({ boothId: String(i * 9) })),
  );
  const selected = Array.from({ length: 99 }, (_, i) => String(1199 - 9 * i));
  selected.push(selected[0]);
  for (const isLocal of [true, false]) {
    ctx.isLocal = isLocal;
    const library = listBooths(ctx.t, isLocal);
    for (const ids of [undefined, selected]) {
      const candidates = ids
        ? [...new Set(ids)]
            .map((id) => library.find((b) => b.id === id))
            .filter(Boolean)
        : library;
      for (const args of [
        {},
        { marked: true },
        { hasMenu: false },
        { missing: false },
        { missing: true, hasMenu: true },
        { day: 2, marked: false, missing: true },
        { color: 3, priority: 0, hasMenu: false },
      ]) {
        const expected = candidates.filter((b) => {
          const image = !!(b.imageUrl || b.photoId);
          const saved =
            args.hasMenu ?? (ids || args.missing === true ? undefined : true);
          return (
            (!args.day || b.day === args.day) &&
            (!args.color || b.color === args.color) &&
            (args.marked == null || args.marked === b.marked) &&
            (args.priority == null || args.priority === b.priority) &&
            (args.missing == null || args.missing === !image) &&
            (saved == null || saved === !!(image || b.menuUrl))
          );
        });
        const fetched = [];
        let offset = 0;
        do {
          const page = listSavedMenus({ ...args, ids, offset, limit: 13 }, ctx);
          assert.equal(page.total, expected.length);
          fetched.push(...page.results.map((b) => b.id));
          assert.ok(page.nextOffset === null || page.nextOffset > offset);
          offset = page.nextOffset;
        } while (offset !== null);
        assert.deepEqual(
          fetched,
          expected.map((b) => b.id),
        );
      }
    }
  }
});

test("a malformed oversized UTF-8 row cannot block following IDs", () => {
  const longName = "星".repeat(1023) + "🎵".repeat(90000);
  const ctx = context([
    { id: "first", menuUrl },
    { id: "large", name: longName, menuUrl },
    { id: "last", menuUrl },
  ]);
  const ids = [
    "first",
    "large",
    "last",
    ...Array.from({ length: 97 }, (_, i) => String(i) + "\u0001".repeat(197)),
  ];
  assert.equal(valid({ ids }, savedTool.inputSchema), true);
  const first = listSavedMenus({ ids }, ctx);
  assert.equal(first.nextOffset, 1);
  const second = listSavedMenus({ ids, offset: first.nextOffset }, ctx);
  assert.ok(
    Buffer.byteLength(
      JSON.stringify({ id: crypto.randomUUID(), result: second }),
    ) <
      256 * 1024,
  );
  assert.deepEqual(
    second.results.map((b) => b.id),
    ["large", "last"],
  );
  assert.equal(second.nextOffset, null);
  assert.equal(second.results[0].truncated, true);
  assert.ok(second.results[0].name.isWellFormed());
  assert.equal(second.results[0].menuUrl, menuUrl);
  assert.equal(ctx.t.booths[1].name, longName);
});

test("public menu URLs reject private route encodings and signed fragments", () => {
  for (const url of [
    "https://example.org/%61pi/secret",
    "https://example.org/other%2fapi%2Fsecret",
    "https://example.org/%6dedia/secret",
    "https://device.local../secret",
    "https://example.org/#access_token=secret",
    "https://example.org/#/path?%74oken%3Dsecret",
    "https://example.org/?sessionid=secret",
    "https://example.org/?sign=secret",
    "https://example.org/?authkey=secret",
    "https://example.org/?jwt=secret",
  ])
    assert.equal(publicLink(url), undefined, url);
  for (const url of [
    menuUrl,
    "https://www.pixiv.net/users/123",
    "https://pbs.twimg.com/media/demo.jpg?format=jpg&name=large",
    "https://example.org/menu#page2",
  ])
    assert.equal(publicLink(url), url);
});
