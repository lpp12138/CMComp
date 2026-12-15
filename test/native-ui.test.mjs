import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { preview } from "vite";

test("mobile bundle signs in on the device without an extension, a localhost service or a PWA update", async (t) => {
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
  for (const device of ["android", "ios"]) {
    const page = await browser.newPage({
      locale: "zh-CN",
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    page.setDefaultTimeout(12000);
    const calls = [];
    page.on("request", (r) => {
      if (/\/api\/|\/sw\.js|circle\.ms/.test(r.url())) calls.push(r.url());
    });
    await page.addInitScript((platform) => {
      if (platform === "android") window.androidBridge = {};
      else window.webkit = { messageHandlers: { bridge: {} } };
      delete URL.parse;
      delete URL.canParse;
      window.testCalls = [];
      window.Capacitor = {
        PluginHeaders: [
          {
            name: "CircleSession",
            methods: [{ name: "run", rtype: "promise" }],
          },
        ],
        nativePromise: async (name, method, input) => {
          window.testCalls.push([
            name,
            method,
            input.slot,
            input.show,
            !!input.url,
            input.script.includes("data-webcatalog-wcid"),
          ]);
          return {
            result: {
              status: input.show ? (input.url ? "login" : "idle") : "ready",
              rows: [],
              visibleIds: [],
            },
          };
        },
      };
    }, device);
    await page.goto(server.resolvedUrls.local[0]);
    await page
      .getByRole("button", { name: "Circle.ms", exact: true })
      .first()
      .click();
    const modal = page.locator("dialog[open]");
    await modal.getByText(/在本机登录/).waitFor();
    assert.equal(await modal.getByText(/Chrome|扩展/).count(), 0);
    await modal
      .getByRole("button", { name: "登录 Circle.ms", exact: true })
      .click();
    await modal.getByText("已连接 Circle.ms，目录将在后台读取。").waitFor();
    assert.deepEqual(
      await page.evaluate(() =>
        window.testCalls.filter((x) => x[2] === "list"),
      ),
      [
        ["CircleSession", "run", "list", true, false, true],
        ["CircleSession", "run", "list", true, true, true],
        ["CircleSession", "run", "list", false, false, true],
      ],
    );
    assert.deepEqual(calls, []);
    await page.close();
  }
});
