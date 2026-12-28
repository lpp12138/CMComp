import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { once } from "node:events";
import { createServer } from "node:http";
import { createApp } from "../server.mjs";

test("search settings share the draft, probe the selected service, and keep model credentials out of Exa", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (
    !chromium ||
    !existsSync(chromium.executablePath()) ||
    !existsSync("dist/index.html")
  )
    return t.skip("Build and install Chromium first");
  async function start(server) {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
    return "http://127.0.0.1:" + server.address().port;
  }
  const base = await start(createApp(undefined, { CMCOMP_MODE: "web" }));
  const calls = [];
  const service = await start(
    createServer(async (req, res) => {
      let data = "";
      for await (const chunk of req) data += chunk;
      calls.push({ url: req.url, body: JSON.parse(data) });
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          output: [
            {
              type: "message",
              content: [
                {
                  type: "output_text",
                  text: "Comic Market",
                  annotations: [
                    { type: "url_citation", url: "https://example.org/market" },
                  ],
                },
              ],
            },
          ],
        }),
      );
    }),
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
    viewport: { width: 320, height: 780 },
  });
  page.setDefaultTimeout(6000);
  await page.route("https://**/*", (r) => r.abort());
  await page.goto(base);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  await button("本地设置").click();
  const protocol = page.getByLabel("联网搜索协议");
  const address = page.getByLabel("接口地址", { exact: true });
  await address.fill("https://api.openai.com?key=hidden");
  assert.equal(
    await page.locator(".model-endpoint").textContent(),
    "https://api.openai.com/v1/chat/completions",
  );
  await page.getByText(/OpenAI Responses.*需要模型 API Key/).waitFor();
  await page.locator("#tab-search").click();
  await button("配置搜索服务 · API Key").click();
  await page
    .getByLabel("API Key", { exact: true })
    .and(page.locator(":focus"))
    .waitFor();
  await address.fill(service + "/custom/v1");
  await page.getByLabel("模型名称", { exact: true }).fill("fixture");
  await page.getByLabel("API Key", { exact: true }).fill("fixture-key");
  await page.locator("#tab-search").click();
  await page.getByText(/未识别搜索服务/).waitFor();
  await protocol.selectOption("openai");
  await button("测试联网搜索").click();
  await page.getByText(/测试通过，已收到搜索结果/).waitFor();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/custom/v1/responses");
  assert.equal(calls[0].body.input, "Comic Market");
  await protocol.selectOption("exa");
  assert.equal(await page.getByText(/测试通过，已收到搜索结果/).count(), 0);
  const sent = [];
  await page.route("**/api/agent/websearch", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { results: [] } });
  });
  await button("测试联网搜索").click();
  await page.getByText(/没有搜索结果/).waitFor();
  assert.deepEqual(sent, [{ searchMode: "exa", query: "Comic Market" }]);
  const delay = Promise.withResolvers();
  await page.route("**/api/agent/websearch", async (route) => {
    await delay.promise;
    await route
      .fulfill({ json: { results: [{ title: "late" }] } })
      .catch(() => {});
  });
  await button("测试联网搜索").click();
  await button("取消").click();
  delay.resolve();
  await page.getByText("已取消", { exact: true }).waitFor();
  await page.locator("#tab-model").click();
  assert.equal(await protocol.inputValue(), "exa");
  await button("保存设置").click();
  await page.reload();
  await button("本地设置").click();
  await page.locator("#tab-search").click();
  assert.equal(await protocol.inputValue(), "exa");
  await protocol.selectOption("off");
  assert.equal(await button("测试联网搜索").count(), 0);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
});
