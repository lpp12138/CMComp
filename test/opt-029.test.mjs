import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("catalog counts PR slots and preserves offscreen keyboard navigation", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import CatalogGrid from "/src/CatalogGrid.jsx";
    const root = createRoot(document.querySelector("main"));
    window.renderRows = (length, prCount) => {
      const rows = Array.from({length}, (_, id) => ({
        id, name: "Circle "+id, hall:"西1", day:1, space:"a01a",
        pr:Array(3).fill("data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=")
      }));
      root.render(React.createElement(CatalogGrid, { rows, prCount }));
    };
    renderRows(200, 0);
  `;
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    envFile: false,
    build: { write: false, rolldownOptions: { input: "catalog-window-test" } },
    plugins: [
      {
        name: "catalog-window-test",
        resolveId: (id) => (id === "catalog-window-test" ? id : null),
        load: (id) => (id === "catalog-window-test" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 620, height: 700 } });
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><main style="width:550px"></main>',
    }),
  );
  await page.goto("http://catalog.invalid/");
  await page.addStyleTag({
    content: output.find((f) => f.fileName.endsWith(".css")).source,
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const open = (id) => page.locator(`[data-cut-id="${id}"] .cg-open`);
  const count = () => page.locator(".cg-card").count();
  const settle = () =>
    page.evaluate(async () => {
      for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
    });
  await open(199).waitFor();
  assert.equal(await count(), 200);
  await t.test("200 booths with three PRs each", async () => {
    await page.evaluate(() => renderRows(200, 3));
    await page.locator(".cg-pr").first().waitFor();
    await settle();
    const cards = await count();
    t.diagnostic("Mounted cards of 800: " + cards);
    assert.ok(cards > 4 && cards < 100);
    await page.locator(".cg-pr").nth(2).focus();
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await open(199).waitFor();
    assert.ok((await count()) < 100);
    assert.equal(await page.locator(".cg-pr:focus").count(), 1);
    await page.keyboard.press("ArrowRight");
    assert.equal(
      await open(1).evaluate((node) => node === document.activeElement),
      true,
    );
    await page.evaluate(() => scrollTo(0, 0));
    await settle();
  });
  await t.test("wheel far away and resume arrow navigation", async () => {
    await page.evaluate(() => renderRows(1000, 0));
    await page.locator(".cg-window").waitFor();
    await settle();
    await open(1).focus();
    const height = await page.evaluate(() => document.body.scrollHeight);
    await page.mouse.wheel(0, height);
    await open(999).waitFor();
    await settle();
    assert.equal(await page.evaluate(() => document.body.scrollHeight), height);
    assert.ok((await count()) < 100);
    const focused = () =>
      page.evaluate(
        () => document.activeElement.closest(".cg-card")?.dataset.cutId,
      );
    assert.equal(await focused(), "1");
    for (let i = 1; i <= 16; i++) {
      await page.keyboard.press("ArrowDown");
      assert.equal(await focused(), String(1 + i * 4));
    }
    await settle();
    assert.ok((await count()) < 100);
    assert.ok((await open(65).boundingBox()).y < 700);
    await page.mouse.wheel(0, -height);
    await open(0).waitFor();
    await settle();
    assert.equal(await focused(), "65");
    await page.keyboard.press("ArrowUp");
    assert.equal(await focused(), "61");
  });
  await t.test("wider and shorter layouts retire obsolete overscan rows", async () => {
    await page.setViewportSize({ width: 2200, height: 1440 });
    await page.evaluate(() => {
      document.activeElement.blur();
      document.querySelector("main").style.width = "270px";
      scrollTo(0, 0);
    });
    await settle();
    await page.evaluate(() => scrollTo(0, 10));
    await settle();
    await page.evaluate(() => {
      document.querySelector("main").style.width = "2160px";
    });
    await settle();
    const wide = await count();
    t.diagnostic("Mounted cards at 16 columns: " + wide);
    assert.ok(wide >= 16 * 6 && wide <= 16 * 10);
    await page.setViewportSize({ width: 2200, height: 480 });
    await settle();
    const short = await count();
    assert.ok(short >= 16 * 2 && short < wide);
    await open(0).focus();
    await page.keyboard.press("ArrowDown");
    assert.equal(await open(16).evaluate((node) => node === document.activeElement), true);
  });
});
