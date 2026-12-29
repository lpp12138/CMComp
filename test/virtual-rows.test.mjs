import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogMargins, packCatalog } from "../src/useCatalogWindow.js";
import { measureRows, rowAt, rowOffsets } from "../src/virtualRows.js";
import { windowDirectory } from "../agent/macDirectory.js";

test("grid mounts the image lookahead on tall screens with a bounded reverse buffer", () => {
  assert.deepEqual(catalogMargins(1000, 240, 9, 1), [5, 10]);
  assert.deepEqual(catalogMargins(1000, 240, 9, -1), [10, 5]);
  assert.deepEqual(catalogMargins(1000, 240, 9, 0), [5, 5]);
  assert.deepEqual(catalogMargins(1000, 240, 9, 1, true), [2, 2]);
  assert.deepEqual(catalogMargins(1600, 190, 24, 1), [2, 2]);
});

test("page boundaries use whole double desks and independently wrapping PR cards", () => {
  const rows = [
    { space: "a01a", pr: ["1", "2", "3"] },
    { space: "a01ab" },
    { space: "b02a", secondThumbnailUrl: "two", pr: ["end"] },
  ];
  const layout = packCatalog(rows, 4, 2, rows.length);
  assert.deepEqual(Array.from(layout.lines), [0, 1, 1]);
  assert.deepEqual(layout.starts, [0, 3, 5, 9, 13, 14]);
  assert.deepEqual(layout.entries.slice(0, 6), [
    { index: 0, pr: -1 },
    { index: 0, pr: 0 },
    { index: 0, pr: 1 },
    { index: 1, pr: -1 },
    { index: 2, pr: -1 },
    { index: 2, pr: 0 },
  ]);
  assert.equal(layout.entries.filter((e) => e.index < 0).length, 8);
});

test("variable row heights preserve hidden rows and propagate deltas to all later anchors", () => {
  const rows = Array.from({ length: 3000 }, (_, id) => ({ id }));
  const sizes = new Map();
  const offsets = rowOffsets(rows, sizes, 100);
  const children = [
    null,
    ...[126, 0, 99].map((height) => ({
      getBoundingClientRect: () => ({ height }),
    })),
  ];
  for (let i = 0; i < 2; i++)
    measureRows(offsets, sizes, rows, 30, 33, children, 1);
  assert.deepEqual(
    Array.from(offsets.slice(30, 35)),
    [3000, 3126, 3226, 3325, 3425],
  );
  assert.equal(offsets.at(-1), 300025);
  assert.equal(rowAt(offsets, 3126), 31);
  assert.equal(rowAt(offsets, 3125.9), 30);
  assert.equal(rowAt(offsets, -100), 0);
  assert.equal(rowAt(offsets, 1e6), 2999);
});

test("detached Circle reader preserves uneven groups, reopens old pages and leaves visible sheets intact", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium) return t.skip("Install Chromium first");
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const p = await browser.newPage();
  await p.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<style>section {display:flex;flex-wrap:wrap}article{width:150px;height:50px}</style><div class="page-content"><div></div></div>',
    }),
  );
  await p.goto("https://webcatalog.circle.ms/circle/list");
  await p.evaluate(() => {
    const parent = document.querySelector(".page-content > div");
    for (const [i, n] of [123, 96, 81, 102, 98, 100, 100].entries()) {
      const group = document.createElement("section");
      group.id = "p" + (i + 1);
      group.innerHTML = '<article data-webcatalog-wcid="1"></article>'.repeat(
        n,
      );
      parent.append(group);
    }
    Object.defineProperty(document, "hidden", {
      get: () => true,
      configurable: true,
    });
  });
  const heights = () =>
    p.evaluate(() =>
      [...document.querySelectorAll("section")].map(
        (x) => x.getBoundingClientRect().height,
      ),
    );
  const before = await heights();
  const run = async (offset) => {
    await p.evaluate(windowDirectory, {
      directory: true,
      offset,
      directoryUrl: p.url(),
    });
    assert.deepEqual(await heights(), before);
    return p
      .locator("[data-cmcomp-parked]")
      .evaluateAll((es) => es.map((e) => e.id));
  };
  assert.deepEqual(await run(500), ["p1", "p2", "p3"]);
  assert.deepEqual(await run(0), ["p3", "p4", "p5", "p6"]);
  await p.evaluate(() => delete document.hidden);
  assert.deepEqual(await run(500), []);
  assert.equal(await p.locator("article").count(), 700);
});
