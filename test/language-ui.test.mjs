import assert from "node:assert/strict";
import test from "node:test";
import { build } from "vite";

test("settings switch language live, preserve draft, persist choice and return to system language", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium)
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel });
        break;
      } catch {}
    }
  if (!browser) return t.skip("Chrome / Chromium unavailable");
  t.after(() => browser.close());
  const { output } = await build({
    logLevel: "error",
    envFile: false,
    build: { write: false },
  });
  const assets = new Map(output.map((file) => ["/" + file.fileName, file]));
  const origin = "http://127.0.0.1:4317";
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    locale: "zh-HK",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(8000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
    const file = assets.get(
      url.pathname === "/" ? "/index.html" : url.pathname,
    );
    if (!file) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: file.code || file.source,
      contentType: file.fileName.endsWith(".js")
        ? "text/javascript"
        : "text/" + file.fileName.split(".").pop(),
    });
  });
  const choose = (name) =>
    page
      .locator(".pref-language")
      .getByRole("button", { name, exact: true })
      .click();
  const verify = async (lang, title) => {
    await page.locator('html[lang="' + lang + '"]').waitFor();
    assert.equal(await page.title(), "CMComp · " + title);
  };
  const checkLanguagePosition = async () => {
    await page.locator("#tab-display").click();
    const settings = await page
      .locator("#panel-display .preferences")
      .first()
      .boundingBox();
    const language = await page.locator(".pref-language").boundingBox();
    assert.ok(language.y >= settings.y + settings.height);
  };
  await page.goto(origin + "/?event=C110");
  await verify("zh-TW", "攤位地圖");
  await page
    .getByRole("button", { name: "本地設定", exact: true })
    .first()
    .click();
  await page.getByLabel("模型名稱", { exact: true }).fill("unsaved");
  await checkLanguagePosition();
  await choose("English");
  await verify("en", "Map");
  await page.locator("#tab-model").click();
  assert.equal(
    await page.getByLabel("Model name", { exact: true }).inputValue(),
    "unsaved",
  );
  await page.locator("#tab-display").click();
  assert.equal(
    await page
      .getByRole("button", { name: "English" })
      .getAttribute("aria-pressed"),
    "true",
  );
  await page.reload();
  await verify("en", "Map");
  await page
    .getByRole("button", { name: "Settings", exact: true })
    .first()
    .click();
  await page.setViewportSize({ width: 360, height: 760 });
  await checkLanguagePosition();
  await choose("简体中文");
  await verify("zh-CN", "摊位地图");
  await choose("日本語");
  await verify("ja", "マップ");
  assert.ok(
    await page
      .locator(".pref-language button")
      .evaluateAll((buttons) =>
        buttons.every(
          (b) => b.getBoundingClientRect().right <= window.innerWidth,
        ),
      ),
  );
  await choose("繁體中文");
  await verify("zh-TW", "攤位地圖");
  await choose("跟隨系統 · 繁體中文");
  assert.equal(await page.evaluate(() => localStorage["cmcomp.lang"]), "auto");
  assert.equal(
    await page
      .getByRole("button", { name: /跟隨系統 ·/ })
      .getAttribute("aria-pressed"),
    "true",
  );
  assert.ok(page.url().endsWith("?event=C110"));
});
