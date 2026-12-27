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
  const languagePicker = page.locator(".pref-language select");
  const choose = (label) => languagePicker.selectOption({ label });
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
  assert.equal(await languagePicker.inputValue(), "en");
  assert.deepEqual(await languagePicker.locator("option").allTextContents(), [
    "跟隨系統 · 繁體中文",
    "简体中文",
    "繁體中文",
    "日本語",
    "English",
    "한국어",
  ]);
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
  await choose("한국어");
  await verify("ko", "부스 지도");
  await choose("日本語");
  await verify("ja", "マップ");
  assert.ok(
    await languagePicker.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return (
        rect.left >= 0 && rect.right <= window.innerWidth && rect.height >= 44
      );
    }),
  );
  await choose("繁體中文");
  await verify("zh-TW", "攤位地圖");
  await choose("English");
  await choose("跟隨系統 · 繁體中文");
  await verify("zh-TW", "攤位地圖");
  assert.equal(await page.evaluate(() => localStorage["cmcomp.lang"]), "auto");
  assert.equal(await languagePicker.inputValue(), "auto");
  assert.ok(page.url().endsWith("?event=C110"));

  await page.evaluate(async () => {
    await caches.open("cmcomp-images-v1:/");
    await caches.open("cmcomp-images-v1:/.C110");
  });
  await page.locator("#tab-cache").click();
  const panel = page.locator("#panel-cache");
  await panel.getByText(/另有舊版/).waitFor();
  await panel.getByLabel("容量上限").selectOption("128");
  await panel.getByLabel("保留期限").selectOption("30");
  await page.locator("#tab-display").click();
  await choose("English");
  await page.locator("#tab-cache").click();
  assert.equal(await panel.getByLabel("Keep for").inputValue(), "30");
  await page.locator(".settings-title .primary").click();
  await page.locator(".settings-dirty").waitFor({ state: "hidden" });
  await page.reload();
  await page.locator(".bar .agent-link").click();
  await page.locator("#tab-cache").click();
  assert.equal(await panel.getByLabel("Size limit").inputValue(), "128");
  assert.equal(await panel.getByLabel("Keep for").inputValue(), "30");
  await panel.getByText(/earlier versions/).waitFor();
  await page.setViewportSize({ width: 320, height: 680 });
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
  assert.ok(
    await page
      .locator(".settings-tabs button")
      .evaluateAll((tabs) =>
        tabs.every((tab) => tab.scrollWidth <= tab.clientWidth + 1),
      ),
  );
  await panel.getByRole("button", { name: "Clear image cache" }).click();
  await panel.getByText("Image cache cleared").waitFor();
  assert.deepEqual(await page.evaluate(() => caches.keys()), [
    "cmcomp-images-v1:/",
  ]);
  await panel.getByRole("checkbox", { name: "Automatically cache online menu images" }).uncheck();
  assert.equal(await panel.getByLabel("Keep for").isDisabled(), true);
  await page.locator(".settings-title .primary").click();
  await page.locator(".settings-dirty").waitFor({ state: "hidden" });
  assert.equal(
    await page.evaluate(
      () => JSON.parse(localStorage["cmcomp.menuCache.C110"]).enabled,
    ),
    false,
  );
  assert.equal(
    await page.evaluate(() => localStorage["cmcomp.menuCache"]),
    undefined,
  );
});
