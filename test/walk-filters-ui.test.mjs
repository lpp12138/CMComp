import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";

test("fullscreen map combines stars, requests, colors and individual selections without the sidebar", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-walk-"));
  const server = await createServer({
    cacheDir,
    server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
  });
  t.after(async () => {
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  });
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(10000);
  await page.route("**/*", (r) =>
    r.request().url().startsWith(origin) ? r.continue() : r.abort(),
  );
  await page.goto(origin + "?event=C110");
  const toggle = page.locator(".walk-filter-toggle");
  await toggle.waitFor();
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("cmcomp-personal", 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction("workspace", "readwrite");
          const booths = [1, 2, 2, 0].map((color, i) => ({
            id: "id" + i,
            name: "Circle " + i,
            hall: "东1",
            day: 1,
            space: "A0" + (i + 1) + "a",
            marked: i !== 2,
            color,
          }));
          const items = booths.slice(0, 3).map((b) => ({
            id: "item" + b.id,
            name: "Book",
            boothId: b.id,
            quantity: 1,
          }));
          tx.objectStore("workspace").put(
            { event: "C110", maps: {}, booths, items },
            "C110",
          );
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
  await page.locator(".toggle-map-list").tap();
  await page.locator(".cv-expand").tap();
  const dialog = page.locator("dialog.walk-filters[open]");
  const status = dialog.getByRole("status");
  const tap = (name) => dialog.getByRole("button", { name, exact: true }).tap();
  await toggle.tap();
  assert.equal(await status.innerText(), "4 / 4");
  await tap("星标");
  assert.equal(await status.innerText(), "3 / 4");
  await tap("有购买需求");
  assert.equal(await status.innerText(), "2 / 4");
  await tap("收藏色 1");
  assert.equal(await status.innerText(), "1 / 4");
  await tap("收藏色 2");
  await dialog.locator(".pm-individual summary").tap();
  await dialog.getByText("Circle 0").tap();
  assert.equal(await status.innerText(), "1 / 4");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.locator(".map-shell.expanded").waitFor();
  await toggle.tap();
  assert.equal(await status.innerText(), "1 / 4");
  await dialog.locator(".walk-search input").fill("Circle 0");
  assert.equal(await status.innerText(), "0 / 4");
  await tap("清除筛选");
  assert.equal(await status.innerText(), "4 / 4");
  await tap("查看地图");
  await dialog.waitFor({ state: "hidden" });
  await page.locator(".map-shell.expanded .cv-expand").tap();
  assert.ok(await page.locator("#map-list").isHidden());

  // Long labels at maximum type size must not cover the search button.
  await page.evaluate(() => {
    localStorage["cmcomp.lang"] = "ja";
    localStorage["cmcomp.density"] = "field";
    localStorage["cmcomp.scale"] = "1.4";
  });
  await page.setViewportSize({ width: 606, height: 840 });
  await page.reload();
  await page.locator(".cv-expand").tap();
  const find = await page.locator(".cv-find").boundingBox();
  const toolbar = await page.locator(".atlas-menu").boundingBox();
  assert.ok(find.x + find.width < toolbar.x);
});
