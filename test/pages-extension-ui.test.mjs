import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { preview } from "vite";

test("Pages browser tab connects to Circle through the packaged extension", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  const dir = fileURLToPath(new URL("../output/CMComp-X", import.meta.url));
  if (
    !chromium ||
    !existsSync(chromium.executablePath()) ||
    !existsSync(dir + "/connect.html") ||
    !existsSync("output/pages/index.html")
  )
    return t.skip("Build all targets and install Playwright Chromium first");
  const server = await preview({
    mode: "pages",
    base: "/CMComp/",
    build: { outDir: "output/pages" },
    preview: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => server.close());
  const url = "http://127.0.0.1:4173/CMComp/";
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    locale: "zh-CN",
    args: [
      "--host-resolver-rules=MAP *.circle.ms ~NOTFOUND",
      "--disable-extensions-except=" + dir,
      "--load-extension=" + dir,
    ],
  });
  t.after(() => context.close());
  context.setDefaultTimeout(24000);
  // Exercise the extension's registered preview origin without reserving a shared port.
  await context.route(url + "**", async (route) => {
    const local = route
      .request()
      .url()
      .replace(url, server.resolvedUrls.local[0]);
    await route.fulfill({ response: await route.fetch({ url: local }) });
  });
  await context.route("https://webcatalog.circle.ms/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><input type=password>",
    }),
  );
  const page = context.pages()[0] || (await context.newPage());
  await page.goto(url);
  const button = (root, name) =>
    root.getByRole("button", { name, exact: true });
  await button(page, "连接 Circle.ms").first().click();
  const modal = page.locator("dialog[open]");
  async function respond(id) {
    const approval = context.waitForEvent("page", {
      predicate: (p) => p.url().startsWith("chrome-extension://"),
    });
    await button(modal, "连接 Circle.ms").click();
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
  await respond("#cancel");
  await modal.getByText("未授权连接，请重试。").waitFor();
  const login = context.waitForEvent("page", {
    predicate: (p) => !p.url().startsWith("chrome-extension://"),
  });
  await respond("#allow");
  const catalog = await login;
  await catalog.locator("input[type=password]").waitFor();
  await modal.getByText("请在 Circle.ms 标签页登录，登录后自动同步").waitFor();
  await catalog.setContent(
    '<!doctype html><div data-webcatalog-wcid="2"><div>2日目 西「え」17b</div><div>社团二</div></div>',
  );
  await page.bringToFront();
  await modal.getByText("已连接 Circle.ms，目录将在后台读取。").waitFor();
  await button(modal, "断开扩展").click();
  await button(modal, "连接 Circle.ms").waitFor();
  assert.equal(await button(modal, "浏览官网社团列表").count(), 0);
});
