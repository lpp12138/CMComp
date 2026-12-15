import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { getEventListeners } from "node:events";
import { preview } from "vite";
import { windowsSession } from "../src/windowsSession.js";

test("WebView2 pairs out-of-order replies and drops expired requests", async () => {
  const bridge = new EventTarget();
  const sent = [];
  bridge.postMessage = (message) => sent.push(message);
  const reply = (data) =>
    bridge.dispatchEvent(new MessageEvent("message", { data }));
  const session = windowsSession(bridge);
  const directory = session.run({ slot: "list" });
  const work = session.run({ slot: "work" });
  assert.notEqual(sent[0].id, sent[1].id);
  reply({ id: "stale", result: {} });
  reply({ id: sent[1].id, result: { status: "ready" } });
  reply({ id: sent[0].id, error: "offline" });
  await assert.rejects(directory, /offline/);
  assert.deepEqual(await work, { result: { status: "ready" } });
  await assert.rejects(
    windowsSession(bridge, 5).run({ slot: "list" }),
    /Circle.ms/,
  );
  reply({ id: sent[2].id, result: {} });
  bridge.postMessage = () => {
    throw Error("closed");
  };
  await assert.rejects(session.run({ slot: "list" }), /closed/);
  assert.equal(getEventListeners(bridge, "message").length, 0);
});

test("Windows bundle reaches Circle via WebView2 without Chrome extensions or a local server", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (
    !chromium ||
    !existsSync(chromium.executablePath()) ||
    !existsSync("output/windows/index.html")
  )
    return t.skip("Build the Windows UI and install Chromium first");
  const server = await preview({
    mode: "windows",
    build: { outDir: "output/windows" },
    preview: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(12000);
  const requests = [];
  page.on("request", (r) => {
    if (/\/api\/|\/sw\.js|circle\.ms/.test(r.url())) requests.push(r.url());
  });
  await page.addInitScript(() => {
    window.calls = [];
    window.chrome ??= {};
    const webview = (window.chrome.webview = new EventTarget());
    webview.postMessage = ({ id, slot, script, show, url }) => {
      window.calls.push([
        slot,
        show,
        url,
        script.includes("data-webcatalog-wcid"),
      ]);
      const result = {
        status: show ? (url ? "login" : "idle") : "ready",
        rows: [],
        visibleIds: [],
      };
      queueMicrotask(() =>
        webview.dispatchEvent(
          new MessageEvent("message", { data: { id, result } }),
        ),
      );
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page
    .getByRole("button", { name: "Circle.ms", exact: true })
    .first()
    .click();
  const modal = page.locator("dialog[open]");
  await modal
    .getByRole("button", { name: "登录 Circle.ms", exact: true })
    .click();
  await modal.getByText("已连接 Circle.ms，目录将在后台读取。").waitFor();
  assert.deepEqual(
    await page.evaluate(() => window.calls.filter((c) => c[0] === "list")),
    [
      ["list", true, undefined, true],
      ["list", true, "https://webcatalog.circle.ms/circle/list", true],
      ["list", false, undefined, true],
    ],
  );
  assert.deepEqual(requests, []);
});
