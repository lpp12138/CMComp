import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build } from "vite";

test("save notifications update a persistent live region across expiry", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium) {
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel });
        break;
      } catch {}
    }
  }
  if (!browser) return t.skip("Install Chromium first");
  t.after(() => browser.close());
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-status-148-"));
  t.after(() => rm(cacheDir, { recursive: true, force: true }));
  const { output } = await build({
    cacheDir,
    logLevel: "error",
    envFile: false,
    build: { write: false },
  });
  const assets = new Map(output.map((asset) => ["/" + asset.fileName, asset]));
  const origin = "http://127.0.0.1:4317";
  const page = await browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(10000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
    const asset = assets.get(
      url.pathname === "/" ? "/index.html" : url.pathname,
    );
    if (!asset) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: asset.code ?? asset.source,
      contentType: asset.fileName.endsWith(".js")
        ? "text/javascript"
        : "text/" + asset.fileName.split(".").pop(),
    });
  });
  await page.goto(origin);
  await page.locator(".actions .agent-link").click();
  const save = page.getByRole("button", { name: "保存设置", exact: true });
  await save.waitFor();
  const empty = await page.evaluateHandle(() =>
    [...document.querySelectorAll('[role="status"]')].filter(
      (node) => !node.textContent.trim(),
    ),
  );
  const announcement = page
    .getByRole("status")
    .filter({ hasText: "已保存本地设置" });
  await save.click();
  await announcement.locator(".toast").waitFor();
  assert.ok(
    await announcement.evaluate(
      (node, initial) => initial.includes(node),
      empty,
    ),
  );
  assert.match(
    await announcement.ariaSnapshot(),
    /status[\s\S]*已保存本地设置/,
  );
  const region = await announcement.elementHandle();
  await page.waitForFunction(
    (node) => node.isConnected && !node.textContent.trim(),
    region,
  );
  await save.click();
  await announcement.locator(".toast").waitFor();
  assert.ok(
    await announcement.evaluate((node, previous) => node === previous, region),
  );
});
