import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createApp } from "../server.mjs";
import { connectBridge } from "../src/bridge.js";
import { settings, saveSettings } from "../src/agent.js";
import { tools } from "../agent/mcpTools.js";

async function serve(t) {
  const server = createApp(undefined, { CMCOMP_MODE: "web" }).listen(
    0,
    "127.0.0.1",
  );
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return "http://127.0.0.1:" + server.address().port;
}

test("session-only credentials do not leave stale write and enabled switches on a fresh tab", () => {
  globalThis.localStorage = {};
  globalThis.sessionStorage = {};
  saveSettings({ enabled: true, writable: true, bridgeKey: "test" });
  assert.equal(settings().writable, true);
  globalThis.sessionStorage = {};
  assert.equal(settings().enabled, false);
  assert.equal(settings().writable, false);
});

test("stdio refuses non-local destinations and malformed keys before connecting", () => {
  for (const [url, key, pattern] of [
    ["https://example.invalid", "synthetic", /本机 CMComp/],
    ["http://localhost:4317", "bad key", /无效字符/],
  ]) {
    const result = spawnSync(process.execPath, ["agent/mcp.mjs"], {
      env: { CMCOMP_URL: url, CMCOMP_BRIDGE_KEY: key },
      input:
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "get_context" },
        }) + "\n",
      timeout: 5000,
      encoding: "utf8",
    });
    const reply = JSON.parse(result.stdout).result;
    assert.equal(reply.isError, true);
    assert.match(reply.content[0].text, pattern);
    assert.ok(!result.stdout.includes(key));
  }
});

test("self-check only probes the active workspace, never forwards client arguments or private data", async (t) => {
  const base = await serve(t);
  const key = crypto.randomUUID();
  const check = (secret) =>
    fetch(base + "/api/agent/bridge/check", {
      method: "POST",
      headers: { Authorization: "Bearer " + secret },
      body: JSON.stringify({
        name: "set_mark",
        args: { marked: true },
        command: "ignored",
      }),
    });
  const ready = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const calls = [];
  const stop = connectBridge(
    key,
    async (name, args) => {
      calls.push([name, args]);
      entered.resolve();
      await release.promise;
      return {
        workspace: "team",
        event: "C109",
        writable: false,
        private: "sensitive",
      };
    },
    (ok) => {
      if (ok) ready.resolve();
    },
    base,
  );
  t.after(stop);
  await ready.promise;
  assert.equal((await check("wrong")).status, 503);
  const job = check(key);
  await Promise.race([
    entered.promise,
    job.then(() => {
      throw Error("self-check didn't reach the UI");
    }),
  ]);
  assert.equal((await check(key)).status, 429);
  release.resolve();
  const result = await (await job).json();
  assert.deepEqual(result, {
    ok: true,
    workspace: "team",
    event: "C109",
    writable: false,
    tools: tools.length,
  });
  assert.deepEqual(calls, [["get_context", {}]]);
});

test(
  "local settings generate usable client configs, verify permissions and rotate keys",
  { timeout: 45000 },
  async (t) => {
    const { chromium } = await import("playwright-core").catch(() => ({}));
    if (
      !chromium ||
      !existsSync(chromium.executablePath()) ||
      !existsSync("dist/index.html")
    )
      return t.skip("Build and install Chromium first");
    const base = await serve(t);
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const context = await browser.newContext({
      locale: "zh-CN",
      serviceWorkers: "block",
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    await page.route("https://**/*", (r) => r.abort());
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (code) => {
            if (window.denyCopy) throw Error("Clipboard unavailable");
            window.output = code;
          },
        },
      }),
    );
    await page.goto(base);
    const button = (name) =>
      page.getByRole("button", { name, exact: true }).first();
    await page.route("**/api/agent/info", (route) =>
      route.fulfill({ json: { modelTools: true } }),
    );
    await button("本地设置").click();
    await page.getByRole("tab", { name: "服务连接" }).click();
    const enable = page.getByLabel("开启本机 MCP 连接");
    await enable.check();
    const endpoint = page.locator(".mcp-endpoint");
    await endpoint.getByText(base, { exact: true }).waitFor();
    await endpoint
      .getByText("POST " + base + "/api/agent/bridge/call")
      .waitFor();
    await endpoint.getByText(/无法读取启动路径/).waitFor();
    assert.equal(await button("复制 Codex 配置").count(), 0);
    await page.evaluate(() => (window.denyCopy = true));
    await button("复制本机地址").click();
    await endpoint.getByText(/手动复制/).waitFor();
    await page.evaluate(() => (window.denyCopy = false));
    await button("复制本机地址").click();
    assert.equal(await page.evaluate(() => window.output), base);
    await page.unroute("**/api/agent/info");
    await button("重新读取本机配置").click();
    await endpoint.getByText(process.execPath, { exact: true }).waitFor();
    await endpoint.getByText(/mcp\.mjs$/).waitFor();
    assert.ok(
      await endpoint.evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
    await button("保存设置").click();
    const probe = button("本机 MCP 自检");
    await probe.click();
    await page.getByText(/自检通过.*只读/).waitFor();
    await page.evaluate(() => (window.denyCopy = true));
    await button("复制 JSON").click();
    const manual = page.locator("#panel-connections textarea[readonly]");
    assert.equal(
      JSON.parse(await manual.inputValue()).mcpServers.cmcomp.env.CMCOMP_URL,
      base,
    );
    await button("隐藏").click();
    await manual.waitFor({ state: "detached" });
    await page.evaluate(() => (window.denyCopy = false));
    await button("复制 Gemini CLI 配置").click();
    const {
      mcpServers: { cmcomp },
    } = JSON.parse(await page.evaluate(() => window.output));
    assert.equal(cmcomp.timeout, 320000);
    assert.equal(cmcomp.command, process.execPath);
    assert.equal(cmcomp.env.CMCOMP_URL, base);
    assert.ok(existsSync(cmcomp.args[0]));
    const old = cmcomp.env.CMCOMP_BRIDGE_KEY;
    assert.ok(old);
    await button("复制 Codex 配置").click();
    const toml = await page.evaluate(() => window.output);
    assert.ok(toml.includes(old) && toml.includes("tool_timeout_sec = 320"));
    await button("复制 JSON").click();
    assert.equal(
      JSON.parse(await page.evaluate(() => window.output)).mcpServers.cmcomp
        .timeout,
      undefined,
    );
    await page.getByLabel("允许 MCP 写入当前清单").check();
    await probe.waitFor({ state: "hidden" });
    await button("保存设置").click();
    await probe.click();
    await page.getByText(/自检通过.*可写/).waitFor();
    await page.getByLabel("在这台设备记住 MCP 连接密钥").check();
    await button("重新生成密钥").click();
    await endpoint.getByText(/仍使用原配置/).waitFor();
    await endpoint.getByText(base, { exact: true }).waitFor();
    await probe.waitFor({ state: "hidden" });
    await button("保存设置").click();
    await probe.click();
    await page.getByText(/自检通过.*可写/).waitFor();
    const revoked = await fetch(base + "/api/agent/bridge/check", {
      method: "POST",
      headers: { Authorization: "Bearer " + old },
    });
    assert.equal(revoked.status, 503);
    const second = await context.newPage();
    second.setDefaultTimeout(10000);
    await second.route("https://**/*", (r) => r.abort());
    await second.goto(base);
    await second.getByRole("button", { name: "本地设置", exact: true }).click();
    await second.getByRole("tab", { name: "服务连接" }).click();
    await second.getByText("此密钥已连接其他窗口").waitFor();
    await second
      .locator(".mcp-endpoint")
      .getByText(base, { exact: true })
      .waitFor();
    assert.equal(
      await second.getByRole("button", { name: "本机 MCP 自检" }).count(),
      0,
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.close();
    await second.getByRole("button", { name: "本机 MCP 自检" }).click();
    await second.getByText(/自检通过.*可写/).waitFor();
    await second.getByLabel("开启本机 MCP 连接").uncheck();
    await second.getByText("保存设置后才会断开 MCP").waitFor();
    await second.getByRole("button", { name: "保存设置", exact: true }).click();
    await second
      .getByText("保存设置后才会断开 MCP")
      .waitFor({ state: "hidden" });
    assert.equal(await second.locator(".mcp-endpoint").count(), 0);
  },
);

test(
  "a client error is diagnosed without echoing a private message, and a new check can succeed",
  { timeout: 15000 },
  async (t) => {
    const base = await serve(t);
    const key = crypto.randomUUID();
    const ready = Promise.withResolvers();
    let count = 0;
    const stop = connectBridge(
      key,
      async () => {
        if (!count++) throw Error("sensitive error " + key);
        return { workspace: "merged", event: "C109", writable: false };
      },
      (ok) => {
        if (ok) ready.resolve();
      },
      base,
    );
    t.after(stop);
    await ready.promise;
    const check = async () =>
      (
        await fetch(base + "/api/agent/bridge/check", {
          method: "POST",
          headers: { Authorization: "Bearer " + key },
        })
      ).json();
    assert.deepEqual(await check(), { ok: false, stage: "workspace" });
    assert.equal((await check()).workspace, "merged");
  },
);
