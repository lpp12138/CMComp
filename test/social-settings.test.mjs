import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";

test("social settings grant and revoke this tab through the packaged extension", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  const dir = fileURLToPath(new URL("../output/CMComp-X", import.meta.url));
  if (
    !chromium ||
    !existsSync(chromium.executablePath()) ||
    !existsSync(dir + "/reader.js")
  )
    return t.skip("Build the extension and install Chromium first");

  const base = "http://127.0.0.1:4173/CMComp/";
  const { output } = await build({
    mode: "pages",
    base: "/CMComp/",
    logLevel: "error",
    envFile: false,
    build: { write: false },
  });
  const assets = new Map(output.map((file) => [base + file.fileName, file]));
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    locale: "zh-CN",
    viewport: { width: 360, height: 760 },
    serviceWorkers: "block",
    args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir],
  });
  t.after(() => context.close());
  context.setDefaultTimeout(8000);
  await context.route(/^https?:/, (route) => {
    const url = route.request().url().split("?")[0];
    const file = assets.get(url === base ? base + "index.html" : url);
    if (!file) return route.abort();
    return route.fulfill({
      body: file.code || file.source,
      contentType: url.endsWith(".js")
        ? "text/javascript"
        : url.endsWith(".css")
          ? "text/css"
          : "text/html",
    });
  });
  const page = context.pages()[0] || (await context.newPage());
  await page.goto(base);
  await page
    .getByRole("button", { name: "本地设置", exact: true })
    .first()
    .click();
  await page.getByRole("tab", { name: "服务连接" }).click();
  const panel = page.locator("#panel-connections");
  const button = (name) => panel.getByRole("button", { name, exact: true });
  async function respond(id) {
    const approval = context.waitForEvent("page", {
      predicate: (p) => p.url().startsWith("chrome-extension://"),
    });
    await button("连接浏览器扩展").click();
    const popup = await approval;
    // Both actions close the popup, sometimes before Chromium acknowledges mouseup.
    const choice = popup.locator(id);
    await choice.click({ trial: true });
    await Promise.all([
      popup.waitForEvent("close"),
      choice.click().catch((error) => {
        if (!popup.isClosed() || !error.message.includes("Target page, context or browser has been closed"))
          throw error;
      }),
    ]);
  }
  await panel.getByText("未连接浏览器扩展", { exact: true }).waitFor();
  await respond("#cancel");
  await panel.getByText("未授权连接，请重试。").waitFor();
  await respond("#allow");
  await panel.getByText("已连接浏览器扩展", { exact: true }).waitFor();
  assert.equal(await button("连接浏览器扩展").count(), 0);
  await button("断开扩展").click();
  await button("连接浏览器扩展").waitFor();
  await button("重新检查").click();
  await panel.getByText("未连接浏览器扩展", { exact: true }).waitFor();
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));

  // Simulate an older or unavailable extension without changing the browser profile.
  await page.evaluate(() => {
    chrome.runtime.sendMessage = async () => ({ enabled: false });
  });
  await button("重新检查").click();
  await panel.getByText(/请更新 CMComp 扩展/).waitFor();
  assert.equal(await button("连接浏览器扩展").count(), 0);
  await page.evaluate(() => {
    chrome.runtime.sendMessage = async () => {
      throw Error("Receiving end does not exist.");
    };
  });
  await button("重新检查").click();
  await panel.getByText(/请在同一桌面浏览器安装/).waitFor();
  assert.match(
    await panel
      .getByRole("link", { name: "下载 Chrome 扩展" })
      .getAttribute("href"),
    /CMComp-X\.zip$/,
  );
});
