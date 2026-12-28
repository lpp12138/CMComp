import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { preview } from "vite";

test("mobile model picker, chat and web search use authenticated native requests", async (t) => {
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
    page.setDefaultTimeout(5000);
    await page.route("https://ollama.com/**", (r) => r.abort());
    await page.addInitScript((platform) => {
      if (platform === "android") window.androidBridge = {};
      else window.webkit = { messageHandlers: { bridge: {} } };
      window.modelCalls = [];
      window.Capacitor = {
        isNativePlatform: () => true,
        PluginHeaders: [
          {
            name: "CapacitorHttp",
            methods: [{ name: "request", rtype: "promise" }],
          },
        ],
        nativePromise: async (name, method, options) => {
          if (name !== "CapacitorHttp" || method !== "request") return {};
          window.modelCalls.push(options);
          const path = new URL(options.url).pathname;
          const data = {
            "/v1/models": { data: [{ id: "glm-5.3-flash" }] },
            "/v1/chat/completions": {
              choices: [{ message: { role: "assistant", content: "OK" } }],
            },
            "/api/web_search": {
              results: [
                {
                  url: "https://example.org/",
                  title: "Comic Market",
                  content: "Test result",
                },
              ],
            },
          }[path];
          return { status: data ? 200 : 404, data };
        },
      };
    }, device);
    await page.goto(server.resolvedUrls.local[0]);
    const tap = (name) =>
      page.getByRole("button", { name, exact: true }).first().tap();
    await tap("本地设置");
    await page
      .getByPlaceholder(/https:\/\/api.openai/)
      .fill("https://ollama.com/v1");
    await page.getByPlaceholder("本机免密服务可留空").fill("fixture");
    await tap("获取模型列表");
    await page
      .getByLabel("选择模型", { exact: true })
      .selectOption("glm-5.3-flash");
    await tap("测试模型连接");
    await page.getByText("已连接 · OK").waitFor();
    await page.getByText("搜索", { exact: true }).tap();
    await tap("测试联网搜索");
    await page.getByText("测试通过，已收到搜索结果").waitFor();
    const calls = await page.evaluate(() => window.modelCalls);
    assert.deepEqual(
      calls.map((c) => c.url),
      [
        "https://ollama.com/v1/models",
        "https://ollama.com/v1/chat/completions",
        "https://ollama.com/api/web_search",
      ],
    );
    for (const call of calls) {
      assert.equal(call.headers.Authorization, "Bearer fixture");
      assert.equal(call.disableRedirects, true);
    }
    assert.equal(JSON.parse(calls[1].data).model, "glm-5.3-flash");
    assert.equal(JSON.parse(calls[2].data).query, "Comic Market");
    await page.close();
  }
});
