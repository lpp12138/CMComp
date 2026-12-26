import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { preview } from "vite";

test("phone layouts keep localized controls, long links and item fields usable", async (t) => {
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
  for (const [locale, circles, menus, shopping] of [
    ["en", "Circles", "Menus", "Shopping"],
    ["ja", "サークル一覧", "お品書き", "買い物"],
    ["zh-CN", "社团列表", "品书库", "购买清单"],
    ["zh-TW", "社團列表", "品書庫", "購買清單"],
    ["ko", "서클 목록", "메뉴판", "구매 목록"],
  ]) {
    const page = await browser.newPage({
      locale,
      viewport: { width: 320, height: 680 },
      isMobile: true,
      hasTouch: true,
    });
    page.setDefaultTimeout(8000);
    await page.route("**/*", (r) =>
      r.request().url().startsWith(origin) ? r.continue() : r.abort(),
    );
    const fit = async (selector) => {
      const nodes = page.locator(selector);
      await nodes.first().waitFor();
      const overflow = await nodes.evaluateAll((els) =>
        els
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.width &&
              (r.left < -1 ||
                r.right > innerWidth + 1 ||
                el.scrollWidth > el.clientWidth + 1)
            );
          })
          .map((el) => el.className || el.tagName),
      );
      assert.deepEqual(overflow, [], locale + " " + selector);
    };
    await page.goto(origin);
    await page.locator(".bar .connect").tap();
    await fit("dialog[open] .search button");
    await page.locator("dialog .dialogtitle button").tap();
    const nav = page.locator(".bar nav");
    const tab = (name) => nav.getByRole("button", { name, exact: true });
    await tab(circles).tap();
    await page.locator(".directory").waitFor();
    assert.equal(await page.locator("dialog[open]").count(), 0, locale);
    await tab(menus).tap();
    await page.locator(".top .actions > .primary").tap();
    const dialog = page.locator("dialog[open]");
    await dialog.locator('[name="name"]').fill("Test Circle");
    await dialog.locator('[name="space"]').fill("ケ54a");
    await dialog
      .locator('[name="socialUrl"]')
      .fill("https://very-long-social-profile-domain.example.org/");
    await dialog.locator('button[type="submit"].primary').tap();
    await fit(".gallery .entry");
    await fit(".gallery .mr-links a");
    await fit(".filterbar button");
    await tab(shopping).tap();
    await page.locator(".top .actions > .primary").tap();
    await dialog.locator(".batch-name input").first().fill("Book");
    await dialog.locator(".batch-total button").tap();
    await dialog.locator(".batch-name input").nth(1).fill("Badge");
    await fit(".batch-row");
    assert.ok(
      await dialog
        .locator(".batch-name input")
        .first()
        .evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 16),
    );
    await dialog.locator('button[type="submit"]').tap();
    await page
      .locator(".shopping")
      .getByText("Badge", { exact: true })
      .first()
      .waitFor();
    await fit(".purchase-group .item");
    await fit(".purchase-link");
    await fit(".order-filters");
    await fit(".bar nav button:visible");
    const group = page.locator(".purchase-group");
    const badge = group.locator(".item").filter({ hasText: "Badge" });
    await badge.locator(".line-check").tap();
    await badge.locator('.line-check[aria-pressed="true"]').waitFor();
    await page.locator(".order-filters button[aria-pressed]").tap();
    await badge.waitFor({ state: "hidden" });
    assert.equal(await group.locator(".item").count(), 1);
    await fit(".order-filters small");
    await page.locator(".order-filters button.flat").tap();
    await badge.waitFor();
    await group.locator(".append-order").tap();
    await fit("dialog[open] .batch-row");
    await dialog.locator(".dialogtitle button").tap();
    await page.locator(".bar .agent-link").tap();
    await page.evaluate(() => {
      document.documentElement.dataset.density = "field";
      document.documentElement.style.setProperty("--type-scale", "1.4");
    });
    await fit(".agent-local button");
    for (const tab of await page.getByRole("tab").all()) {
      await tab.tap();
      await fit(".settings-tabs button");
      await fit(".settings-content [role=tabpanel]:visible");
    }
    await page.close();
  }
});
