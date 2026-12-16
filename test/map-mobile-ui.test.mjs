import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { preview } from "vite";

test("mobile map sheets, floor and zoom controls remain reachable across languages", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (
    !chromium ||
    !existsSync(chromium.executablePath()) ||
    !existsSync("output/mobile/index.html")
  )
    return t.skip("Build the mobile client and install Chromium first");
  const server = await preview({
    mode: "mobile",
    build: { outDir: "output/mobile" },
    preview: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const origin = server.resolvedUrls.local[0];
  for (const locale of ["zh-CN", "zh-TW", "ja", "en"]) {
    const page = await browser.newPage({
      locale,
      viewport: { width: 320, height: 640 },
      hasTouch: true,
      isMobile: true,
    });
    page.setDefaultTimeout(7000);
    await page.route("**/*", (r) =>
      r.request().url().startsWith(origin) ? r.continue() : r.abort(),
    );
    await page.goto(origin);
    await page.locator(".atlas-menu button").last().tap();
    assert.equal(await page.locator("html").getAttribute("lang"), locale);
    await page.locator(".atlas-presets button").nth(1).tap();
    await page.locator(".atlas-menu button").first().tap();
    await page.locator(".atlas-strategy select").selectOption("accessible");
    assert.ok(
      await page
        .locator(".atlas-panel")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
      locale,
    );
    await page.locator(".atlas-header button").tap();
    await page.locator(".cv-expand").tap();
    await page.locator(".cv-find input").fill("ケ54");
    await page.locator(".cv-find button").tap();
    await page.locator(".cv-info").waitFor();
    for (const width of [320, 720]) {
      await page.setViewportSize({ width, height: width === 320 ? 640 : 360 });
      for (const selector of [".atlas-floors button", ".cv-controls button"]) {
        const buttons = page.locator(selector);
        assert.ok((await buttons.count()) >= 3);
        for (const button of await buttons.all())
          await button.tap({ trial: true });
      }
    }
    const find = async (q) => {
      await page.locator(".cv-find input").fill(q);
      await page.locator(".cv-find button").tap();
    };
    await find("水曜日 東イ29b");
    await page
      .locator('.cv-days button[aria-pressed="true"]')
      .filter({ hasText: "Day 2" })
      .waitFor();
    await page.locator(".cv-info b").filter({ hasText: "イ29b" }).waitFor();
    await find("火 东 i29");
    await page
      .locator('.cv-days button[aria-pressed="true"]')
      .filter({ hasText: "Day 1" })
      .waitFor();
    const choices = page.locator(".cv-choices button");
    await choices.first().waitFor();
    assert.equal(await choices.count(), 2);
    assert.match(await page.locator(".cv-info b").first().innerText(), /イ29/);
    await choices.last().tap();
    assert.match(await page.locator(".cv-info b").first().innerText(), /I29/);
    assert.equal(await choices.last().getAttribute("aria-pressed"), "true");
    assert.ok(
      await page
        .locator(".cv-info")
        .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    );
    await find("木東イ29");
    await page.locator(".cv-message").first().waitFor();
    assert.equal(await page.locator(".cv-info").count(), 0);
    await page.close();
  }
});
