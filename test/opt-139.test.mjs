import test from "node:test";
import { createServer } from "vite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
test("detail rows discard obsolete heights across 620px while retaining the visible circle", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium) return t.skip("Install Chromium first");
  const cacheDir = mkdtempSync(join(tmpdir(), "cmcomp139-"));
  const server = await createServer({
    configFile: false,
    envFile: false,
    logLevel: "error",
    cacheDir,
    server: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "detail-fixture",
        resolveId: (id) => (id === "/139.js" ? id : null),
        load: (id) =>
          id === "/139.js"
            ? 'import React from "react";import {createRoot} from "react-dom/client";export {React,createRoot};'
            : null,
      },
    ],
    optimizeDeps: {
      noDiscovery: true,
      include: ["react", "react/jsx-dev-runtime", "react-dom/client"],
    },
  });
  let browser;
  try {
    await server.listen();
    try {
      browser = await chromium.launch();
    } catch (error) {
      if (error.message.includes("Executable doesn"))
        return t.skip("Install Chromium first");
      throw error;
    }
    const page = await browser.newPage({
      viewport: { width: 900, height: 700 },
    });
    page.on("pageerror", console.error);
    await page.route(server.resolvedUrls.local[0], (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><style>body{margin:0}article{height:123px}@media(max-width:620px){article{height:183px}}</style><main></main>",
      }),
    );
    await page.goto(server.resolvedUrls.local[0]);
    await page.evaluate(async () => {
      const { React, createRoot } = await import("/139.js");
      const { default: VirtualDetails } =
        await import("/src/VirtualDetails.jsx");
      const rows = Array.from({ length: 500 }, (_, id) => ({ id }));
      window.pos = { current: null };
      createRoot(document.querySelector("main")).render(
        React.createElement(VirtualDetails, {
          rows,
          positionRef: pos,
          getInset: () => 64,
          renderRow: ({ id }) =>
            React.createElement("article", { key: id }, String(id)),
        }),
      );
    });
    await page.waitForSelector("article");
    const sample = () =>
      page.evaluate(async () => {
        for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
        const row = document.elementFromPoint(5, 64);
        return {
          id: row.innerText,
          top: row.getBoundingClientRect().top,
          origin: pos.current.rect(0).height,
          estimate: pos.current.rect(400).height,
        };
      });
    await page.evaluate(() =>
      window.scrollTo(0, pos.current.rect(270).top - 27),
    );
    const base = await sample(),
      results = [];
    for (const width of [620, 621, 530, 950]) {
      await page.setViewportSize({ width, height: 700 });
      results.push(await sample());
    }

    assert.equal(base.id, "270");
    for (const [i, r] of results.entries()) {
      assert.equal(r.id, base.id);
      assert.equal(r.top, base.top);
      assert.equal(r.estimate, i % 2 ? 116 : 176);
      assert.equal(r.origin, r.estimate);
    }
    await page.setViewportSize({ width: 600, height: 700 });
    await sample();
    await page.evaluate(() =>
      window.scrollBy(0, pos.current.rect(270).top + 150 - 64),
    );
    assert.equal((await sample()).id, base.id);
    await page.setViewportSize({ width: 900, height: 700 });
    const shorter = await sample();
    assert.equal(shorter.id, base.id);
    assert.equal(shorter.top, 64);
  } finally {
    await browser?.close();
    await server.close();
    rmSync(cacheDir, { recursive: true, force: true });
  }
});
