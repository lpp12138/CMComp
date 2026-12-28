import assert from "node:assert/strict";
import test from "node:test";
import { advanceDirectory, directoryOffset } from "../src/feed.js";

const url = "https://webcatalog.circle.ms/circle/list?day=2";
const ids = Array.from({ length: 5100 }, (_, i) => String(i + 10000));
const ends = Array.from({ length: 51 }, (_, i) => (i + 1) * 100);
const order = { url, ids, ends, pageSize: 100 };
const restored = {
  url, order, through: ids.length, ids: ids.slice(0, 100), pageEnds: [100], more: true,
};
const page = (offset) => ({
  url, visibleIds: ids.slice(offset, offset + 100), more: true,
  pageSize: 100, atStart: offset === 0,
});

test("deep cursor replay reuses the displayed order until the next unseen batch", () => {
  let frame = restored;
  for (let offset = 100; offset < ids.length; offset += 100) {
    frame = advanceDirectory(frame, page(offset));
    assert.equal(frame.order === order, true, "order changed at " + offset);
    assert.equal(frame.through, ids.length);
    assert.equal(directoryOffset(frame, "next"), offset + 100);
  }
  assert.deepEqual(frame.ids, ids);
  const watch = { ...page(5000), watchOffset: 5000 };
  assert.equal(advanceDirectory(frame, watch) === frame, true);
  const ended = advanceDirectory(frame, { ...watch, more: false });
  assert.equal(ended.more, false);
  assert.equal(advanceDirectory(ended, { ...watch, more: false }) === ended, true);
});

test("changed, overlapping and final batches still revise the cached tail and raw cursor", () => {
  const changed = advanceDirectory(restored, { ...page(100), visibleIds: ["new"] });
  assert.deepEqual(changed.order.ids, [...restored.ids, "new"]);
  const final = advanceDirectory(restored, { ...page(100), more: false });
  assert.deepEqual(final.order.ids, ids.slice(0, 200));
  const overlap = advanceDirectory(restored, {
    ...page(100), visibleIds: ids.slice(99, 199),
  });
  assert.deepEqual(overlap.pageEnds, [100, 199]);
  assert.equal(directoryOffset(overlap, "next"), 200);
  assert.equal(overlap.order.ends[1], 199);
});

test("switching days sends the target revisions and patches only known records", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  const { existsSync } = await import("node:fs");
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Chromium unavailable");
  const { build } = await import("vite");
  const entry = "day-switch";
  const fixture = `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { useFeed } from "/src/WebCatalog.jsx";
    const booths = Array.from({length: 2100}, (_, i) => ({
      webId: String(10000 + i), catalogRevision: "v1",
      circleDirty: i === 2000, waitForFavorite: i === 2001,
    }));
    const first = { url: "${url.replace("day=2", "day=1")}", ids: ["10000"], ends: [1] };
    window.target = { url: "${url}", ids: booths.slice(2000).map(b => b.webId), ends: [100], pageSize: 100 };
    localStorage["cmcomp.directoryOrders"] = JSON.stringify([first, target]);
    window.loads = [];
    function App() {
      window.feed = useFeed(true, booths, saved => loads.push(!!saved?.cutUpdates), null, () => {});
      return null;
    }
    createRoot(document.getElementById("app")).render(React.createElement(App));
  `;
  const reader = `
    export function agentRequest(_, { action, known }) {
      if (action !== "search" && action !== "next") return { status: "idle" };
      const first = action === "search";
      if (first) window.known = known;
      return {
        url:target.url, status:"ready", pageSize:100, more:first, atStart:first,
        visibleIds:first ? target.ids : ["12100"], rows:[{webId:first ? "12000" : "12100"}]
      };
    }
  `;
  const { output } = await build({
    configFile: false, envFile: false, logLevel: "error",
    build: { write: false, rolldownOptions: { input: entry } },
    plugins: [{
      name: entry,
      resolveId(id) { if (id === entry) return id; },
      load(id) {
        if (id === entry) return fixture;
        if (id.endsWith("/src/agent.js")) return reader;
        if (id.endsWith("/src/personal.js"))
          return "export function personalApi(_, method, data) {return data.visibleCuts ? {cutUpdates:data.rows} : {added:1}}";
      },
    }],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route("**/*", (r) =>
    r.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await page.goto("http://catalog.invalid/");
  await page.addScriptTag({ type: "module", content: output.find((f) => f.isEntry).code });
  await page.waitForFunction(() => window.feed?.message);
  await page.evaluate(() => feed.searchDirectory("", 2));
  await page.waitForFunction(() => feed.day === 2 && !feed.busy);
  assert.deepEqual(await page.evaluate(() => [
    Object.keys(known).length, known["12000"], known["12001"],
    target.ids.slice(2).every(id => known[id] === "v1"), feed.rows.length,
  ]), [1000, undefined, undefined, true, 100]);
  await page.evaluate(() => feed.next());
  await page.waitForFunction(() => loads.length === 2 && !feed.busy);
  assert.deepEqual(await page.evaluate(() => loads), [true, false]);
});
