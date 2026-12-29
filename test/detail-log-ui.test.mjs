import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createServer } from "vite";

test("mobile settings retain the log switch and export or clear local diagnostics", async (t) => {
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
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(8000);
  await page.route("**/*", (route) =>
    route.request().url().startsWith(origin) ||
    route.request().url().startsWith("blob:")
      ? route.continue()
      : route.abort(),
  );
  const open = async () => {
    await page.locator(".bar .agent-link").tap();
    await page.locator("#tab-logs").tap();
  };
  await page.goto(origin + "?event=C109");
  await open();
  const panel = page.locator("#panel-logs");
  const toggle = panel.getByRole("checkbox");
  const exportLogs = panel.getByText("导出日志 CSV");
  assert.equal(await toggle.isChecked(), false);
  assert.ok(await exportLogs.isDisabled());
  await toggle.check();
  await panel.getByText("本机已保存 1 条日志").waitFor();
  await page.reload();
  await open();
  assert.ok(await toggle.isChecked());
  await toggle.uncheck();
  const download = page.waitForEvent("download");
  await exportLogs.tap();
  const file = await download;
  assert.match(file.suggestedFilename(), /^CMComp-log-.*\.csv$/);
  const csv = await readFile(await file.path(), "utf8");
  assert.match(csv, /log.enabled/);
  assert.match(csv, /app.start/);
  assert.match(csv, /page.change/);
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await panel.getByText("清空日志").tap();
  await panel.getByText("确认清空").tap();
  await panel.getByText("本机已保存 0 条日志").waitFor();
  assert.ok(await exportLogs.isDisabled());
});
