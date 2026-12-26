import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build } from "vite";

test("browser default font size and display slider compose at desktop and phone widths", async (t) => {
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
  if (!browser) return t.skip("Chrome / Chromium unavailable");
  t.after(() => browser.close());
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-159-"));
  t.after(() => rm(cacheDir, { recursive: true, force: true }));
  const { output } = await build({
    cacheDir,
    logLevel: "error",
    envFile: false,
    build: { write: false },
  });
  const files = new Map(output.map((file) => ["/" + file.fileName, file]));
  const origin = "http://127.0.0.1:4317";
  const page = await browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
    viewport: { width: 1280, height: 800 },
  });
  page.setDefaultTimeout(10000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
    const file = files.get(url.pathname === "/" ? "/index.html" : url.pathname);
    if (!file) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: file.code || file.source,
      contentType: file.fileName.endsWith(".js")
        ? "text/javascript"
        : "text/" + file.fileName.split(".").pop(),
    });
  });
  const cdp = await page.context().newCDPSession(page);
  const rootSize = () =>
    page.evaluate(() =>
      parseFloat(getComputedStyle(document.documentElement).fontSize),
    );
  await page.goto(origin + "/?event=C110");
  await page
    .getByRole("button", { name: "本地设置", exact: true })
    .first()
    .click();
  await page.locator("#tab-display").click();
  const slider = page.locator(
    '#panel-display .preferences input[type="range"]',
  );
  await slider.waitFor();
  assert.equal(await rootSize(), 14);
  await cdp.send("Page.setFontSizes", { fontSizes: { standard: 24 } });
  assert.equal(await rootSize(), 21);
  await slider.press("End");
  assert.equal(await slider.inputValue(), "1.4");
  assert.ok(Math.abs((await rootSize()) - 29.4) < 0.01);
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await slider.scrollIntoViewIfNeeded();
    const overflow = await page
      .locator("#panel-display, #panel-display *")
      .evaluateAll((nodes) =>
        nodes
          .filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 2)
          .map((n) => [n.tagName, n.className, n.scrollWidth, n.clientWidth]),
      );
    assert.deepEqual(overflow, [], `display settings overflow at ${width}px`);
    const box = await slider.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width, JSON.stringify(box));
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
});
