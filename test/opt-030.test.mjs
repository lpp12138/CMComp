import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("catalog PR names and long-lived cached cuts", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import CatalogGrid from "/src/CatalogGrid.jsx";
    import {savePack} from "/src/offline.js";
    const root = createRoot(document.getElementById("app"));
    window.live = new Set();
    const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
    URL.createObjectURL = blob => {
      const url = create(blob);
      live.add(url);
      return url;
    };
    URL.revokeObjectURL = url => { live.delete(url); revoke(url); };
    window.draw = async withPR => {
      const rows = Array.from({length:withPR ? 1 : 48}, (_, i) => ({
        id:"b"+i, name:"Circle "+i, hall:"西1", day:1, space:"a01a",
        thumbnailUrl:"https://cuts.invalid/"+i,
        pr:withPR ? [1,2,3].map(i => "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==#"+i) : []
      }));
      const blob = await new Promise(done => document.createElement("canvas").toBlob(done));
      await savePack("cuts",new Map(rows.map(row => [row.thumbnailUrl,blob])));
      root.render(React.createElement(CatalogGrid,{rows, prCount:2, readOnly:true}));
    };
    window.unmount = () => root.unmount();
  `;
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    envFile: false,
    build: { write: false, rolldownOptions: { input: "opt-030" } },
    plugins: [
      {
        name: "opt-030",
        resolveId: (id) => (id === "opt-030" ? id : null),
        load: (id) => (id === "opt-030" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 560, height: 540 },
  });
  let cutRequests = 0;
  await page.route("**/*", (route) => {
    if (route.request().resourceType() === "document")
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><div id="app"></div>',
      });
    if (route.request().url().includes("cuts.invalid")) cutRequests++;
    return route.abort();
  });
  await page.goto("http://catalog.invalid/");
  await page.addStyleTag({
    content: output.find((f) => f.fileName.endsWith(".css")).source,
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  await page.waitForFunction(() => !!window.draw);

  await t.test(
    "030 PR actions identify each displayed image before and after errors",
    async () => {
      await page.evaluate(() => draw(true));
      const buttons = page.locator(".cg-pr");
      await buttons.nth(1).waitFor();
      const names = () =>
        buttons.evaluateAll((nodes) => nodes.map((node) => node.ariaLabel));
      const initial = await names();
      const normalTree = await page.locator(".cg-grid").ariaSnapshot();
      await buttons
        .locator("img")
        .evaluateAll((nodes) =>
          nodes.forEach((node) => node.dispatchEvent(new Event("error"))),
        );
      await buttons.locator(".cg-fallback").nth(1).waitFor();
      const retries = await names();
      const errorTree = await page.locator(".cg-grid").ariaSnapshot();
      t.diagnostic(JSON.stringify({ initial, retries }));
      for (let i = 0; i < 2; i++) {
        assert.ok(normalTree.includes('button "' + initial[i] + '"'));
        assert.ok(errorTree.includes('button "' + retries[i] + '"'));
        assert.match(
          initial[i],
          new RegExp("放大.*Circle 0.*第 " + (i + 1) + " 张，共 2 张"),
        );
        assert.match(
          retries[i],
          new RegExp("重试.*Circle 0.*第 " + (i + 1) + " 张，共 2 张"),
        );
        assert.equal(
          await page
            .getByRole("button", { name: retries[i], exact: true })
            .count(),
          1,
        );
      }
      await buttons.nth(1).press("Enter");
      await buttons.nth(1).locator("img").waitFor();
      assert.deepEqual(await names(), [retries[0], initial[1]]);
    },
  );
  await t.test(
    "190 release distant cached images and return offline without unmounting",
    async () => {
      await page.evaluate(() => draw(false));
      await page.locator('[data-cut-id="b47"]').waitFor({ state: "attached" });
      const visit = (i) =>
        page.evaluate(async (index) => {
          const img = document.querySelector(
            '[data-cut-id="b' + index + '"] img',
          );
          img.scrollIntoView({ block: "center" });
          for (let n = 0; n < 120; n++) {
            if (img.naturalWidth && live.has(img.src)) return img.src;
            await new Promise(requestAnimationFrame);
          }
          throw Error("Missing cached cut " + index);
        }, i);
      const first = await visit(0);
      for (let i = 4; i < 48; i += 4) await visit(i);
      assert.equal(await page.locator(".cg-booth").count(), 48);
      t.diagnostic(
        "live object URLs at bottom: " + (await page.evaluate(() => live.size)),
      );
      assert.equal(await page.evaluate((url) => live.has(url), first), false);
      assert.notEqual(await visit(0), first);
      assert.equal(cutRequests, 0);
      await page.evaluate(() => unmount());
      await page.waitForFunction(() => !live.size);
    },
  );
});
