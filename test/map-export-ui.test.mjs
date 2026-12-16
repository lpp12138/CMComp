import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";

test("personal map exports the selected floor or view and remembers island detail", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const server = await createServer({
    mode: "pages",
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  t.after(() => server.close());
  const origin = server.resolvedUrls.local[0];
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 390, height: 840 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(8000);
  await page.route("**/*", (r) =>
    r.request().url().startsWith(origin) ? r.continue() : r.abort(),
  );
  await page.goto(origin + "?event=C109");
  const layers = page.getByRole("button", { name: "地图图层" });
  await layers.click();
  const detail = page.getByLabel("摊位显示");
  await detail.selectOption("1");
  await page.getByLabel("摊位号", { exact: true }).click();
  await page.reload();
  await layers.click();
  assert.equal(await detail.inputValue(), "1");
  for (const area of ["view", "floor", "e123"]) {
    await page.getByLabel("导出范围").selectOption(area);
    await page.getByLabel("图片长边").selectOption("2048");
    await page.getByText("导出 PNG", { exact: true }).click();
    const download = page.waitForEvent("download");
    await page.getByText("保存 PNG", { exact: true }).click();
    const file = await download;
    assert.equal(file.suggestedFilename(), "C109-Day1-1F-" + area + ".png");
    const bytes = await readFile(await file.path());
    assert.equal(bytes.toString("ascii", 1, 4), "PNG");
    assert.equal(
      Math.max(bytes.readUInt32BE(16), bytes.readUInt32BE(20)),
      2048,
    );
    await page.getByLabel("关闭预览").click();
  }
  await page.getByText("恢复默认", { exact: true }).click();
  assert.equal(await detail.inputValue(), "all");
});
