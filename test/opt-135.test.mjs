import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";

test("desktop settings gear shows the current page in both themes and clears on return", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Playwright Chromium first");
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-settings-135-"));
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
    viewport: { width: 1440, height: 900 },
    serviceWorkers: "block",
  });
  await page.route("**/*", (route) => {
    const url = route.request().url();
    return url.startsWith(origin) && !url.startsWith(origin + "api/")
      ? route.continue()
      : route.abort();
  });
  await page.goto(origin + "?event=C109");
  const bar = page.locator(".bar");
  const gear = bar.getByRole("button", { name: "本地设置", exact: true });
  const settings = page.locator(".agent-local");
  const appearance = async () => {
    await page.mouse.move(0, 0);
    return gear.evaluate(async (button) => {
      const style = getComputedStyle(button);
      void style.backgroundColor;
      await Promise.allSettled(button.getAnimations().map((a) => a.finished));
      return [style.backgroundColor, style.color, style.boxShadow];
    });
  };
  await gear.waitFor();
  assert.equal(await bar.locator(".more-pages").isVisible(), false);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => document.documentElement.dataset.theme = value, theme);
    const inactive = await appearance();
    await gear.click();
    await settings.waitFor();
    assert.equal(await gear.getAttribute("aria-current"), "page");
    assert.notDeepEqual(await appearance(), inactive, theme);
    await settings.getByRole("button", { name: "返回", exact: true }).click();
    await settings.waitFor({ state: "hidden" });
    assert.equal(await gear.getAttribute("aria-current"), null);
    assert.deepEqual(await appearance(), inactive, theme);
  }
  const brand = bar.locator(".brand");
  assert.equal(await brand.innerText(), "CMComp");
  assert.equal(await brand.getByRole("img").count(), 0);
});
