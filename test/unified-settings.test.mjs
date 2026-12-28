import assert from "node:assert/strict";
import test from "node:test";
import { build } from "vite";

test("unified settings persist choices and isolate the settings day from the active map", async (t) => {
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
    locale: "zh-CN",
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
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const settings = page.locator(".bar .agent-link");
  const tab = (id) => page.locator("#tab-" + id).click();
  const budget = page.locator('#panel-trip input[inputmode="numeric"]');
  const date = page.locator("#panel-trip .model-choice");
  const close = () => page.locator("dialog[open] .dialogtitle button").click();
  const back = () => page.locator(".settings-title button").first().click();
  await page.goto(origin + "/?event=C110");
  await settings.click();
  await page.locator("#panel-model .memory-settings").waitFor();
  await tab("search");
  const scanTimeout = page.locator("#panel-search").getByLabel("本批品书查找超时");
  await scanTimeout.selectOption("120");
  await page.getByRole("button", { name: "从社交媒体寻找品书" }).click();
  const inDialog = page.locator("dialog[open]").getByLabel("本批品书查找超时");
  await inDialog.waitFor();
  assert.equal(await inDialog.inputValue(), "120");
  await inDialog.selectOption("60");
  await close();
  assert.equal(await scanTimeout.inputValue(), "60");
  await tab("catalog");
  await page.getByLabel("品书浏览方式").selectOption("continuous");
  await page.getByLabel("地图摊位列表").selectOption("hide");
  await page.getByLabel("社团展示方式").selectOption("small");
  await page.getByRole("textbox", { name: "优先显示" }).fill("Test");
  await tab("trip");
  await budget.fill("１,２００");
  assert.equal(await budget.inputValue(), "1200");
  await date.selectOption("2");
  assert.equal(await budget.inputValue(), "");
  await budget.fill("500");
  await page.getByText("本地底图", { exact: true }).click();
  await page.locator("dialog[open]").getByText(/Day 2/).waitFor();
  const dialog = page.locator("dialog[open]");
  const map = page.getByText("本地底图", { exact: true });
  const reset = dialog.getByRole("button", { name: "恢复示意图" });
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "day2.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await dialog.waitFor({ state: "hidden" });
  await date.selectOption("1");
  await map.click();
  await dialog.getByText(/Day 1/).waitFor();
  assert.equal(await reset.count(), 0);
  await close();
  await date.selectOption("2");
  await map.click();
  page.once("dialog", (confirmation) => confirmation.accept());
  await reset.click();
  await dialog.waitFor({ state: "hidden" });
  await map.click();
  assert.equal(await reset.count(), 0);
  await close();
  await tab("connections");
  await page.getByText(/仅 C109 的 Circle.ms 社团支持查找链接/).waitFor();
  for (const name of ["Circle.ms", "我的队伍"]) {
    await page
      .locator("#panel-connections")
      .getByRole("button", { name, exact: true })
      .click();
    await close();
  }
  await back();
  await page.locator(".layout.map-only").waitFor();
  await page.locator(".toggle-map-list").click();
  await settings.click();
  await tab("trip");
  assert.equal(await date.inputValue(), "1");
  assert.equal(await budget.inputValue(), "1200");
  await page.reload();
  await settings.click();
  await tab("catalog");
  assert.equal(await page.getByLabel("地图摊位列表").inputValue(), "show");
  assert.equal(
    await page.getByLabel("品书浏览方式").inputValue(),
    "continuous",
  );
  assert.equal(await page.getByLabel("社团展示方式").inputValue(), "small");
  assert.equal(
    await page.getByRole("textbox", { name: "优先显示" }).inputValue(),
    "Test",
  );
  await tab("trip");
  await date.selectOption("2");
  assert.equal(await budget.inputValue(), "500");
  assert.deepEqual(errors, []);
});
