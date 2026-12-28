import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("mounted catalog cuts release distant Blob URLs and restore from the pack", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import CatalogGrid from "/src/CatalogGrid.jsx";
    import {savePack} from "/src/offline.js";
    import {cacheMenuImage} from "/src/menuCache.js";
    const rows = Array.from({length: 120}, (_, id) => ({
      id, name: "Circle "+id, hall:"西1", day:1, space:"a01a",
      thumbnailUrl: "https://cuts.invalid/" + id
    }));
    const bytes = Uint8Array.from(atob("R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="), c=>c.charCodeAt(0));
    const entries = new Map(rows.map(r=>[r.thumbnailUrl,new Blob([bytes],{type:"image/gif"})]));
    const live = window.live = new Set();
    const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = blob => {
      const url = create(blob);
      live.add(url);
      return url;
    };
    URL.revokeObjectURL = url => {
      live.delete(url);
      revoke(url);
    };
    const root = createRoot(document.querySelector("main"));
    window.dispose = () => root.unmount();
    window.testPosters = () => {
      const posters = rows.map(({thumbnailUrl,...b}) => ({
        ...b, imageUrl:"https://posters.invalid/"+b.id
      }));
      window.started = [];
      window.aborted = [];
      const reply = () => new Response(bytes, {headers:{"content-type":"image/gif"}});
      window.fetch = (url, {signal}) => {
        const id = Number(new URL(url).pathname.slice(1));
        started.push(id);
        if (id >= 10) return Promise.resolve(reply());
        return new Promise((resolve,reject) => {
          if (id === 0) window.finishShared = () => resolve(reply());
          signal.addEventListener("abort", () => {
            aborted.push(id);
            reject(signal.reason);
          });
        });
      };
      window.shared = cacheMenuImage(posters[0].imageUrl);
      root.render(React.createElement(CatalogGrid, {rows:posters}));
    };
    savePack("synthetic",entries).then(()=>root.render(React.createElement(CatalogGrid, {rows})));
  `;
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    envFile: false,
    build: { write: false, rolldownOptions: { input: "cut-test" } },
    plugins: [
      {
        name: "cut-test",
        resolveId: (id) => (id === "cut-test" ? id : null),
        load: (id) => (id === "cut-test" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 500 } });
  const unexpected = [];
  await page.route("**/*", (r) => {
    if (r.request().url() !== "http://catalog.invalid/") {
      unexpected.push(r.request().url());
      return r.abort();
    }
    return r.fulfill({
      contentType: "text/html",
      body: "<!doctype html><style>body{margin:0}.cg-card{display:block;height:100px} img{width:50px;height:50px}</style><main></main>",
    });
  });
  await page.goto("http://catalog.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  async function visit(index) {
    await page.evaluate((i) => scrollTo(0, i * 100), index);
    await page.waitForFunction((i) => {
      const images = Array.from(document.querySelectorAll(".cg-card img"));
      return (
        images.length === 120 &&
        images
          .slice(i, i + 5)
          .every((img) => img.naturalWidth && window.live.has(img.src))
      );
    }, index);
  }
  await visit(0);
  const first = await page.evaluate(() => {
    window.original = document.querySelector(".cg-card img");
    return window.original.src;
  });
  const counts = [];
  for (let i = 5; i < 120; i += 5) {
    await visit(i);
    if ((i + 5) % 30 === 0)
      counts.push(await page.evaluate(() => window.live.size));
  }
  t.diagnostic("Active URLs after each 30 cuts: " + counts.join(", "));
  await page.waitForFunction(
    (url) => !window.live.has(url) && window.live.size < 60,
    first,
    { timeout: 5000 },
  );
  // Reverse direction before IndexedDB callbacks from intermediate views settle.
  await page.evaluate(async () => {
    for (const row of [0, 90, 10, 80, 20, 70, 0]) {
      scrollTo(0, row * 100);
      await new Promise(requestAnimationFrame);
    }
  });
  await visit(0);
  await page.waitForFunction(() => {
    const attached = new Set(
      Array.from(document.querySelectorAll(".cg-card img"), (img) => img.src),
    );
    return (
      window.live.size < 60 &&
      [...window.live].every((url) => attached.has(url))
    );
  });
  assert.equal(
    await page.evaluate(
      (url) =>
        window.original === document.querySelector(".cg-card img") &&
        window.original.src !== url,
      first,
    ),
    true,
  );
  assert.deepEqual(unexpected, []);
  // A page with no official cuts falls back to menu posters. Fill all
  // slots with stalled transfers and jump far beyond the first viewport.
  await page.evaluate(() => window.testPosters());
  await page.waitForFunction(
    () => started.length === 3 && !!window.finishShared,
  );
  await visit(70);
  await page.waitForFunction(() => aborted.length === 2);
  assert.equal(await page.evaluate(() => aborted.includes(0)), false);
  assert.equal(
    await page.evaluate(() => started.filter((i) => i < 10).length),
    3,
  );
  assert.equal(
    await page.evaluate(() => {
      finishShared();
      return window.shared;
    }),
    true,
  );
  await page.evaluate(() => window.dispose());
  await page.waitForFunction(() => window.live.size === 0);
});
