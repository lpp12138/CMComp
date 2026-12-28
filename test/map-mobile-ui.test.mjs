import { searchMapByTouch } from "./search-input.mjs";
import { atlasKey, emptyRoute } from "../src/mapScene.js";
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
  for (const locale of ["zh-CN", "zh-TW", "ja", "en", "ko"]) {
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
    await page.locator(".cv-controls").waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    for (const button of await page.locator(".cv-controls button").all())
      await button.tap({ trial: true });
    if (locale === "zh-CN") {
      await searchMapByTouch(page, "水曜日 東イ29b");
      await page.locator(".cv-info > button.primary").tap();
      const dialog = page.locator("dialog[open]");
      await dialog.locator('input[name="name"]').fill("Test Circle 29");
      assert.equal(await dialog.locator('[name="space"]').inputValue(), "イ29b");
      await dialog.locator('button.primary[type="submit"]').tap();
      await dialog.waitFor({ state: "hidden" });
      await page.reload();
      const otherDay = page.locator(".empty button.primary");
      assert.match(await otherDay.innerText(), /Day 2.*1/);
      await otherDay.tap();
      assert.match(
        await page.locator('.days button[aria-pressed="true"]').innerText(),
        /Day 2/,
      );
      await page.getByText("Test Circle 29", { exact: true }).first().waitFor();
      await page.reload();
    }
    await page.setViewportSize({ width: 320, height: 640 });
    await page.locator(".atlas-menu button").last().tap();
    assert.equal(await page.locator("html").getAttribute("lang"), locale);
    await page.locator(".atlas-presets button").nth(1).tap();
    await page.locator(".atlas-menu button").first().tap();
    const strategy = page.locator(".atlas-strategy select");
    const accessible = page.locator('.atlas-walk input[name="accessible"]');
    await strategy.selectOption("manual");
    await accessible.check();
    assert.equal(await strategy.inputValue(), "manual");
    await strategy.selectOption("priority");
    assert.ok(await accessible.isChecked());
    assert.ok(
      await page
        .locator(".atlas-panel")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
      locale,
    );
    await page.locator(".atlas-header button").tap();
    await page.locator(".cv-expand").tap();
    const find = (q) => searchMapByTouch(page, q);
    await find("ケ54");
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
    // Arrival is available directly from the next stop's open sheet.
    if (locale === "en") {
      const key = atlasKey("C109", 1, false) + ".walk";
      const plan = {
        ...emptyRoute,
        mode: "manual",
        via: ["mainInfo"],
        end: "e1",
      };
      await page.evaluate(
        ([k, v]) => localStorage.setItem(k, JSON.stringify(v)),
        [key, plan],
      );
      await page.setViewportSize({ width: 320, height: 640 });
      await page.reload();
      const start = () =>
        page.evaluate((k) => JSON.parse(localStorage[k]).start, key);
      const next = page.locator(".atlas-next button");
      await next.first().tap();
      await page.locator(".cv-info .walk-shortcut button").tap();
      await page.locator(".cv-info").waitFor({ state: "hidden" });
      assert.equal(await start(), "mainInfo");
      await next.last().tap();
      assert.equal(await start(), plan.start);
    }
    await page.close();
  }
});
