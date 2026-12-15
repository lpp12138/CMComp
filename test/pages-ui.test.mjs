import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

const root = new URL("../output/pages/", import.meta.url);
const project = "/CMComp/";
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};
async function listen(t, handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return "http://127.0.0.1:" + server.address().port;
}

function useTool(name, args) {
  return {
    role: "assistant",
    content: null,
    tool_calls: [
      {
        id: "call_" + name,
        type: "function",
        function: { name, arguments: JSON.stringify(args) },
      },
    ],
  };
}

test("Pages project works without an application server, calls local tools with approval, and reopens offline", async (t) => {
  if (!existsSync(new URL("index.html", root)))
    return t.skip("Build output/pages first");
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium)
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, headless: true });
        break;
      } catch {}
    }
  if (!browser) return t.skip("Chrome / Chromium unavailable");
  t.after(() => browser.close());
  const unexpected = [];
  // Only static files beneath the Pages prefix exist. All application server
  // and MCP routes intentionally return 404.
  const origin = await listen(t, async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    if (path.startsWith(project) && req.method === "GET") {
      const file = path.slice(project.length) || "index.html";
      const content = await readFile(new URL(file, root)).catch(() => null);
      if (content) {
        res.writeHead(200, {
          "Content-Type": types[extname(file)] || "application/octet-stream",
          "Cache-Control": "no-store",
        });
        return res.end(content);
      }
    }
    if (path !== "/favicon.ico") unexpected.push(req.method + " " + path);
    res.writeHead(404).end();
  });
  const name = "雪见社",
    item = "测试新刊",
    answer = "已添加一本测试新刊。";
  const requests = [];
  // A separate origin exercises the real CORS and Chat Completions transport.
  const model = await listen(t, async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization",
    );
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    if (req.method === "OPTIONS") return res.writeHead(204).end();
    if (req.url !== "/v1/chat/completions" || req.method !== "POST")
      return res.writeHead(404).end();
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    requests.push(body);
    const prev = body.messages.at(-1);
    const found = prev.role === "tool" ? JSON.parse(prev.content) : {};
    const message =
      requests.length === 4
        ? useTool("recommend_circles", { query: "水彩", limit: 6 })
        : requests.length === 5
          ? {
              role: "assistant",
              content:
                "推荐这些水彩社团。水彩0、水彩1、水彩2、水彩3、水彩4、水彩5",
            }
          : requests.length === 1
            ? useTool("search_circles", { query: name })
            : requests.length === 2 && found.results?.[0]?.name === name
              ? useTool("add_items", {
                  boothId: found.results[0].id,
                  rows: [{ name: item, quantity: 1, price: 600 }],
                })
              : { role: "assistant", content: found.ok ? answer : "没有完成" };
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify({ choices: [{ message }] }));
  });
  const context = await browser.newContext({ locale: "zh-CN" });
  context.setDefaultTimeout(9000);
  const errors = [];
  context.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
  const url = origin + project;
  const page = await context.newPage();
  const button = (p, label) =>
    p.getByRole("button", { name: label, exact: true });
  await page.goto(url);
  for (const width of [320, 390, 740]) {
    await page.setViewportSize({ width, height: 820 });
    await page.locator(".bar nav button.current").waitFor();
    assert.ok(
      await page
        .locator(".bar nav button")
        .evaluateAll((buttons) =>
          buttons.every((b) => b.getBoundingClientRect().bottom <= innerHeight),
        ),
    );
    assert.ok(await page.locator(".bar .agent-link svg").last().isVisible());
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await button(page, "添加摊位").first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("社团名", { exact: true }).fill(name);
  await dialog.getByLabel("摊位号", { exact: true }).fill("ア16a");
  await button(dialog, "保存").click();
  await dialog.waitFor({ state: "hidden" });
  await button(page, "本地设置").click();
  await page.getByLabel("接口地址", { exact: true }).fill(model + "/v1");
  await page.getByLabel("模型名称", { exact: true }).fill("local-test-model");
  await button(page, "保存设置").click();
  await button(page, "返回").click();
  await page.locator('button[aria-label="品书助手"]').click();
  await page.getByLabel("向品书助手提问").fill("查找雪见社，添加一本测试新刊");
  await button(page, "发送问题").click();
  const approve = button(page, "确认修改");
  await approve.waitFor();
  assert.equal(requests.length, 2);
  assert.equal(requests[0].model, "local-test-model");
  assert.ok(
    requests[0].tools.some((t) => t.function.name === "search_circles"),
  );
  assert.equal(requests[1].messages.at(-1).tool_call_id, "call_search_circles");
  await approve.click();
  await page.getByText(answer, { exact: true }).waitFor();
  assert.equal(requests.length, 3);
  assert.equal(requests[2].messages.at(-1).tool_call_id, "call_add_items");
  const assistant = page.locator(".ac-panel");
  await button(assistant, "待购摊位").click();
  await assistant
    .locator(".ac-result")
    .last()
    .locator(".ac-card")
    .filter({ hasText: name })
    .waitFor();
  await button(assistant, "关闭助手").click();
  await button(page, "社团列表").click();
  await button(page, "导入目录").click();
  await dialog
    .locator("textarea")
    .fill(
      Array.from({ length: 6 }, (_, i) =>
        [
          "水彩" + i,
          1,
          "东1",
          "ケ" + (54 - i) + (i ? "a" : "ab"),
          "",
          "",
          "",
          "作者",
          "水彩",
          "",
          url + "icon-180.png",
          i ? "" : url + "icon-192.png",
        ].join(","),
      ).join("\n"),
    );
  await button(dialog, "保存").click();
  await dialog.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 375, height: 820 });
  await button(page, "品书助手").click();
  await page.getByLabel("向品书助手提问").fill("推荐水彩摊位");
  await button(assistant, "发送问题").click();
  await assistant
    .getByText("推荐这些水彩社团。水彩0、水彩1、水彩2、水彩3、水彩4、水彩5")
    .waitFor();
  assert.equal(await assistant.locator(".ac-card").count(), 3);
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".ac-card .double-cut img")].filter(
        (i) => i.naturalWidth > 0,
      ).length === 2,
  );
  assert.ok(!JSON.stringify(requests[4].messages).includes("icon-180.png"));
  await assistant.locator(".ac-more").click();
  assert.equal(await assistant.locator(".ac-card").count(), 6);
  await assistant.locator(".ac-open").last().click();
  assert.equal(await dialog.locator("h3").first().innerText(), "水彩5");
  await button(dialog, "关闭").click();
  await assistant
    .getByText("推荐这些水彩社团。水彩0、水彩1、水彩2、水彩3、水彩4、水彩5")
    .waitFor();
  assert.equal(await assistant.locator(".ac-card").count(), 6);
  await assistant.locator(".ac-map").first().click();
  await page.locator(".ac-mini").waitFor();
  await page.locator(".canvas").waitFor();
  await page.locator(".ac-mini").click();
  await button(assistant, "关闭助手").click();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  assert.equal(
    await page.evaluate(
      async () => (await navigator.serviceWorker.ready).scope,
    ),
    url,
  );
  const manifest = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]').href;
    const data = await (await fetch(link)).json();
    return {
      ...data,
      launch: new URL(data.start_url, link).href,
      links: data.shortcuts.map((s) => new URL(s.url, link).href),
    };
  });
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.launch, url);
  assert.ok(manifest.icons.some((i) => i.purpose === "maskable"));
  await page.close();
  await context.setOffline(true);
  const offline = await context.newPage();
  const response = await offline.goto(url);
  assert.equal(response.fromServiceWorker(), true);
  await button(offline, "购买清单").click();
  await offline.getByText(item, { exact: true }).waitFor();
  await offline.getByText(name, { exact: true }).first().waitFor();
  for (const [index, title] of ["购买清单", "品书库"].entries()) {
    const shortcut = await offline.goto(manifest.links[index]);
    assert.ok(shortcut.fromServiceWorker());
    await offline.locator(".bar nav .current").waitFor();
    assert.equal(await offline.locator(".bar nav .current").innerText(), title);
  }
  const stars = button(offline, "仅看星标");
  await stars.click();
  await button(offline, "摊位地图").click();
  assert.equal(await stars.getAttribute("aria-pressed"), "false");
  await button(offline, "品书库").click();
  assert.equal(await stars.getAttribute("aria-pressed"), "true");
  await offline.goto(manifest.links[1]);
  assert.equal(await stars.getAttribute("aria-pressed"), "true");
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
});
