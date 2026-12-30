import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

async function fixture(t) {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const { output } = await build({
    logLevel: "error",
    envFile: false,
    build: { write: false },
  });
  const assets = new Map(output.map((file) => ["/" + file.fileName, file]));
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const origin = "http://127.0.0.1:4317";
  const page = await browser.newPage({
    viewport: { width: 375, height: 800 },
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(8000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/agent/info")
      return route.fulfill({ json: { modelTools: true } });
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
    const asset = assets.get(
      url.pathname === "/" ? "/index.html" : url.pathname,
    );
    if (!asset) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: asset.code || asset.source,
      contentType: asset.fileName.endsWith(".js")
        ? "text/javascript"
        : "text/" + asset.fileName.split(".").pop(),
    });
  });
  await page.addInitScript(() => {
    window.cmcompNativeLinks = true;
    window.cmcompMacBridgeVersion = 2;
    async function postMessage({ input, cancel }) {
      if (cancel) {
        window.release?.({ status: "idle" });
        return true;
      }
      if (input.directory || !window.mode) return { status: "idle" };
      if (input.action === "resume" && window.mode === "login")
        return { status: "login" };
      if (["watch", "resume"].includes(input.action)) {
        window.pendingRead = [input.action, input.connectionSeconds];
        return new Promise((resolve) => {
          window.release = resolve;
        });
      }
      return { status: "idle" };
    }
    window.webkit = { messageHandlers: { cmcompSession: { postMessage } } };
  });
  await page.goto(origin + "/?event=C109");
  return page;
}

test("Circle.ms shares connection settings and stops stalled login checks on time", async (t) => {
  const page = await fixture(t);
  if (!page) return;
  const panel = page.locator("#panel-connections");
  const open = async () => {
    await page.locator(".bar .agent-link").click();
    await page.locator("#tab-connections").click();
  };
  await open();
  const seconds = "Circle.ms 连接超时",
    minutes = "Circle.ms 登录等待时间";
  assert.equal(await panel.getByLabel(seconds).inputValue(), "0");
  assert.equal(await panel.getByLabel(minutes).inputValue(), "5");
  await panel.getByLabel(seconds).selectOption("5");
  await panel.getByLabel(minutes).selectOption("1");
  await page.reload();
  await open();
  await panel.getByRole("button", { name: "Circle.ms", exact: true }).click();
  const dialog = page.locator("dialog[open]");
  assert.equal(await dialog.getByLabel(seconds).inputValue(), "5");
  assert.equal(await dialog.getByLabel(minutes).inputValue(), "1");
  const connect = dialog.getByRole("button", { name: "登录 Circle.ms" });
  await page.clock.install();
  await page.evaluate(() => (window.mode = "hang"));
  await connect.click();
  await page.waitForFunction(() => window.pendingRead?.[0] === "resume");
  assert.deepEqual(await page.evaluate(() => window.pendingRead), [
    "resume",
    5,
  ]);
  await page.clock.fastForward(5100);
  await dialog.getByText(/Circle.ms 连接超时，请重试/).waitFor();
  await dialog.getByLabel(seconds).selectOption("90");
  await page.evaluate(() => (window.mode = "login"));
  await connect.click();
  await dialog.locator("select:disabled").first().waitFor();
  await page.clock.fastForward(2100);
  await page.waitForFunction(() => window.pendingRead?.[0] === "watch");
  assert.deepEqual(await page.evaluate(() => window.pendingRead), [
    "watch",
    90,
  ]);
  await page.clock.fastForward(58000);
  await dialog.getByText("登录等待超时，请重新连接。").waitFor();
  assert.ok(await dialog.getByLabel(minutes).isEnabled());
  await dialog.locator(".dialogtitle button").first().click();
  assert.equal(await panel.getByLabel(seconds).inputValue(), "90");
});

test("connection limits exclude writes, social lookups and independent chat searches", async (t) => {
  const { circleRequest, circleTimeouts } =
    await import("../src/circleTimeout.js");
  assert.deepEqual(circleTimeouts("invalid"), { seconds: 0, minutes: 5 });
  const saved = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => JSON.stringify({ seconds: 120 }) },
  });
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, "localStorage", saved);
    else delete globalThis.localStorage;
  });
  const send = (_, input) => input;
  for (const body of [
    { action: "favorite" },
    { action: "mapCuts" },
    { action: "search", chat: true },
  ]) {
    assert.equal(await circleRequest(send, body), body);
  }
  for (const action of ["search", "next", "companies", "refreshFavorites"]) {
    assert.equal(
      (await circleRequest(send, { action })).connectionSeconds,
      120,
    );
  }
});
