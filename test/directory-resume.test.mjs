import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceDirectory,
  directoryOffset,
  directorySource,
  restoreDirectory,
  revealDirectory,
  nextCachedEnd,
} from "../src/feed.js";

const list = "https://webcatalog.circle.ms/circle/list";
const url = list + "?keyword=books&day=2&sort=2";
const order = { url, ids: ["b", "a", "c", "d"], ends: [1, 3, 4], pageSize: 1 };
const orders = [
  { ...order, url: list + "?day=1" },
  { ...order, url: url.replace("books", "other") },
  { ...order, url: url.replace("sort=2", "sort=1") },
  { ...order, partial: true, ids: ["c"] },
  order,
];
const restore = (source) => restoreDirectory(orders, source, 1, [1, 2]);
const frame = { url, ids: order.ids, order };

test("restoring the viewport skips empty batches but stops at the first available row", () => {
  const preview = { order, through: 1 };
  assert.equal(nextCachedEnd(preview, new Set(["b", "c"])), 3);
  assert.equal(nextCachedEnd(preview, new Set(["d"])), 4);
  assert.equal(nextCachedEnd(preview, new Set(["b"])), undefined);
});

test("cold restart picks the exact confirmed query and expands only cached batches", () => {
  const preview = restore(directorySource(frame));
  assert.equal(preview.order, order);
  assert.equal(preview.through, 1);
  assert.equal(revealDirectory(preview, "missing"), undefined);
  const revealed = revealDirectory(preview, "a");
  assert.equal(revealed.through, 3);
  assert.equal(revealDirectory(revealed, "b"), revealed);
  assert.equal(directoryOffset(revealed, "next"), 0);
  const live = advanceDirectory(revealed, {
    url,
    visibleIds: ["b"],
    atStart: true,
    more: true,
    pageSize: 1,
  });
  assert.equal(live.through, 3);
  assert.equal(directoryOffset(live, "next"), 1);
});

test("pending and foreign lists cannot replace the selection or revive old hits", () => {
  assert.equal(directorySource({ ...frame, preview: true }), undefined);
  assert.equal(
    directorySource({ ...frame, placement: true, pending: true }),
    undefined,
  );
  assert.equal(
    restore({ url: "https://example.org/circle/list" }).order,
    orders[0],
  );
  assert.equal(restore({ url: list + "?day=3" }).order, orders[0]);
  assert.equal(restore(directorySource({ url, ids: [] })).order, undefined);
  assert.equal(restore({ url: list + "?day=2" }).order, undefined);
});

test("alias and placement results retain their original search context", () => {
  const initialUrl = url.replace("books", "original");
  const source = directorySource({
    ...frame,
    prefix: ["z"],
    original: "original",
    initialUrl,
  });
  const restored = restore(source);
  assert.equal(restored.original, "original");
  assert.equal(restored.initialUrl, initialUrl);
  assert.deepEqual(restored.prefix, ["z"]);
  assert.equal(restored.order, order);
  const placement = restore(directorySource({ ...frame, placement: true }));
  assert.equal(placement.placement, true);
  assert.deepEqual(placement.ids, order.ids);
  assert.equal(placement.order, undefined);
});

test("closing Chromium restores the search without replaying it or paging to the anchor", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  const { existsSync } = await import("node:fs");
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Chromium unavailable");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { build } = await import("vite");
  const dir = await mkdtemp(join(tmpdir(), "cmcomp-directory-resume-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fixture = `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { useFeed } from "/src/WebCatalog.jsx";
    const booths = ["a","b"].map(webId => ({webId}));
    window.calls = [];
    function App() {
      window.feed = useFeed(true, booths, () => {}, null, () => {});
      return null;
    }
    createRoot(document.getElementById("app")).render(React.createElement(App));
  `;
  const agent = `
    export async function agentRequest(_, {action, query, directoryUrl}) {
      calls.push([action, directoryUrl]);
      if (!directoryUrl && action === "resume") return {status:"idle"};
      return {
        status:"ready", more:true, pageSize:1,
        url:action === "resume"
          ? ${JSON.stringify(list + "?day=2&keyword=books&sort=2")}
          : ${JSON.stringify(url)},
        atStart:action !== "next", rows:[], visibleIds:[action === "next" ? "b" : "a"]
      };
    }
  `;
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: "restart-test" } },
    plugins: [
      {
        name: "restart-test",
        resolveId: (id) => (id === "restart-test" ? id : null),
        load(id) {
          if (id === "restart-test") return fixture;
          if (id.endsWith("/src/agent.js")) return agent;
          if (id.endsWith("/src/personal.js"))
            return "export function personalApi(){throw Error('unexpected write')}";
        },
      },
    ],
  });
  for (const cold of [false, true]) {
    const context = await chromium.launchPersistentContext(dir, {
      headless: true,
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      await page.route("**/*", (r) =>
        r.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
      );
      await page.goto("http://catalog.invalid/");
      await page.addScriptTag({
        type: "module",
        content: output.find((f) => f.isEntry).code,
      });
      await page.waitForFunction(() => window.calls?.length && !feed.busy);
      if (!cold) {
        await page.evaluate(() => feed.searchDirectory("books", 2));
        await page.waitForFunction(() => feed.rows.length === 1);
        await page.evaluate(() => feed.next());
        await page.waitForFunction(
          () =>
            JSON.parse(localStorage["cmcomp.directoryOrders"])[0].ids.length ===
            2,
        );
        // A stale response from a failed navigation must never become the saved search.
        await page.evaluate(() => feed.searchDirectory("wrong", 1));
        await page.waitForFunction(() => !feed.busy && !!feed.message);
      } else {
        assert.deepEqual(
          await page.evaluate(() => [feed.keyword, feed.day, feed.rows.length]),
          ["books", 2, 1],
        );
        assert.equal(await page.evaluate(() => feed.revealCached("b")), true);
        await page.waitForFunction(() => feed.rows.length === 2);
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            ),
        );
        assert.deepEqual(await page.evaluate(() => calls), [["resume", url]]);
        await page.evaluate(() => feed.next());
        await page.waitForFunction(() =>
          calls.some(([action]) => action === "next"),
        );
        assert.deepEqual(
          await page.evaluate(() =>
            calls.find(([action]) => action === "next"),
          ),
          ["next", list + "?day=2&keyword=books&sort=2"],
        );
      }
    } finally {
      await context.close();
    }
  }
});
