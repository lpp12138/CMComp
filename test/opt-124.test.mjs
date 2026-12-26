import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";

test("only the visible destination announces the current page across navigation and resize", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Playwright Chromium first");
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-nav-124-"));
  const server = await createServer({
    cacheDir,
    mode: "pages",
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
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
    viewport: { width: 375, height: 812 },
    serviceWorkers: "block",
  });
  await page.route("**/*", (route) => {
    const url = route.request().url();
    return url.startsWith(origin) && !url.startsWith(origin + "api/")
      ? route.continue()
      : route.abort();
  });
  await page.goto(origin + "?event=C109", { waitUntil: "domcontentloaded", timeout: 120000 });
  const bar = page.locator(".bar");
  const current = page.locator('.bar [aria-current="page"], .company-tab[aria-current="page"]');
  async function check(name) {
    const tab = bar.getByRole("button", { name, exact: true });
    await tab.waitFor();
    assert.equal(await current.count(), 1, name);
    assert.equal(await tab.getAttribute("aria-current"), "page", name);
  }
  await check("摊位地图");
  for (const name of ["社团列表", "品书库", "购买清单", "打印地图", "本地设置"]) {
    await bar.getByRole("button", { name, exact: true }).click();
    await check(name);
  }
  await page.setViewportSize({ width: 1366, height: 800 });
  await check("本地设置");
  await bar.getByRole("button", { name: "摊位地图", exact: true }).click();
  await check("摊位地图");
  const companies = page.locator(".company-tab");
  await companies.click();
  assert.equal(await current.count(), 1);
  assert.equal(await companies.getAttribute("aria-current"), "page");
  await companies.click();
  await check("摊位地图");
  await page.evaluate(() => localStorage.setItem("cmcomp.lang", "en"));
  await page.setViewportSize({ width: 320, height: 720 });
  await page.reload();
  await check("Map");
  const shopping = bar.getByRole("button", { name: "Shopping", exact: true });
  const lines = await shopping.evaluate((button) => {
    const text = [...button.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    const range = new Range();
    range.selectNodeContents(text);
    return range.getClientRects().length;
  });
  assert.equal(lines, 1);
});
