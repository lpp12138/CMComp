import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("PRs respect poster slots, data saver and retry with the latest preview", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import { createElement as h } from "react";
    import { createRoot } from "react-dom/client";
    import CatalogGrid from "/src/CatalogGrid.jsx";
    import { ImagePreview } from "/src/ImagePreview.jsx";
    const root = createRoot(document.querySelector("main"));
    Object.defineProperty(navigator, "connection", {value: {saveData: true}});
    window.draw = (space) => {
      const rows = Array.from({length: 12}, (_, id) => ({
        id, name: "Circle " + id, hall: "西1", day: 1, space,
        pr: [0,1,2].map(i => "https://pr.invalid/" + id + "/" + i),
      }));
      root.render(h(ImagePreview, {}, h(CatalogGrid, {rows, readOnly: true})));
    };
    draw("a01a");
  `;
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: "catalog-pr" } },
    plugins: [{
      name: "catalog-pr",
      resolveId: id => id === "catalog-pr" ? id : null,
      load: id => id === "catalog-pr" ? fixture : null,
    }],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 400, height: 400}});
  page.setDefaultTimeout(6000);
  const gate = Promise.withResolvers();
  t.after(() => gate.resolve());
  const requests = [];
  await page.route("**/*", async route => {
    if (route.request().resourceType() === "document")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><style>body{margin:0}.cg-card{box-sizing:border-box;display:block;height:50px}</style><main></main>",
      });
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    await gate.promise;
    if (path === "/0/0" && requests.filter(p => p === path).length === 1)
      return route.abort();
    return route.fulfill({
      contentType: "image/gif",
      body: Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64"),
    });
  });
  await page.goto("http://catalog.invalid/");
  await page.addScriptTag({type: "module", content: output.find(f => f.isEntry).code});
  const active = page.locator(".cg-pr img[src]");
  await active.nth(2).waitFor({state: "attached"});
  assert.equal(await active.count(), 3);
  gate.resolve();
  const first = page.locator(".cg-pr").first();
  await first.locator(".cg-fallback").waitFor();
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".cg-pr img")].filter(img => img.naturalWidth).length === 5,
  );
  assert.deepEqual(requests.sort(), ["/0/0", "/0/1", "/0/2", "/1/0", "/1/1", "/1/2"]);
  await first.click();
  await page.waitForFunction(() =>
    document.querySelector(".cg-pr")?.querySelector("img")?.naturalWidth,
  );
  assert.equal(requests.filter(path => path === "/0/0").length, 2);
  await page.evaluate(() => draw("a02a"));
  await page.locator(".cg-booth").first().getByText(/02/).waitFor();
  await first.click();
  assert.match(await page.locator("dialog").innerText(), /a02a/);
});
