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
    viewport: { width: 1280, height: 800 },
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
    window.profileReads = [];
    const rows = ["a", "b"].map((side, i) => ({
      webId: String(12300 + i),
      name: "Same Name",
      day: 1,
      space: "ケ54" + side,
      revision: "v1",
      favoriteColor: 0,
    }));
    async function postMessage({ input, slot, cancel }) {
      if (cancel) return true;
      const webId = input.target?.profileId;
      if (webId) {
        window.profileReads.push(webId);
        const booth = rows.find((row) => row.webId === webId);
        const socialUrls = ["https://www.pixiv.net/users/" + webId];
        return { status: "ready", rows: [{ ...booth, socialUrls }] };
      }
      if (slot === "list" && input.action !== "watch")
        return {
          status: "ready",
          url: "https://webcatalog.circle.ms/circle/list",
          atStart: true,
          rows,
          visibleIds: rows.map((x) => x.webId),
          pageSize: rows.length,
          more: false,
        };
      return { status: "idle" };
    }
    window.webkit = { messageHandlers: { cmcompSession: { postMessage } } };
    // Simulate an upstream response which is already in flight at cancellation.
    const original = window.fetch.bind(window);
    window.lookups = [];
    window.fetch = async (url, init) => {
      if (url !== "/api/agent/public-profile") return original(url, init);
      const { pixivId, timeoutSeconds } = JSON.parse(init.body);
      window.timeoutSeconds = timeoutSeconds;
      window.lookups.push(pixivId);
      let handle = "author" + pixivId;
      if (window.lookups.length === 1) {
        window.firstSignal = init.signal;
        await new Promise((resolve) => {
          window.finishFirst = resolve;
        });
        handle = "outdated";
      }
      return Response.json({
        links: ["https://x.com/" + handle, "https://skeb.jp/@" + handle],
      });
    };
  });
  await page.goto(origin);
  return page;
}

test("switching between namesakes at a shared desk cancels late Pixiv links and allows retry", async (t) => {
  const page = await fixture(t);
  if (!page) return;
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .click();
  const sheet = page.locator("dialog[open].booth-sheet");
  const open = (id) =>
    page.locator('article[data-web-id="' + id + '"] .cg-open').click();
  const close = async () => {
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });
  };
  const expectOwner = async (id) => {
    const expected = [
      "https://www.pixiv.net/users/" + id,
      "https://x.com/author" + id,
      "https://skeb.jp/@author" + id,
    ];
    for (const url of expected)
      await sheet.locator('.mr-links a[href="' + url + '"]').waitFor();
    const actual = await sheet
      .locator(".mr-links a")
      .evaluateAll((links) =>
        links
          .map((link) => link.href)
          .filter((href) => /pixiv\.net|x\.com|skeb\.jp/.test(href)),
      );
    assert.deepEqual(actual.sort(), expected.sort());
  };
  await open("12300");
  await page.waitForFunction(() => !!window.finishFirst);
  await close();
  await open("12301");
  await expectOwner("12301");
  assert.equal(await page.evaluate(() => window.firstSignal.aborted), true);
  await page.evaluate(() => window.finishFirst());
  await expectOwner("12301");
  await close();
  await open("12300");
  await expectOwner("12300");
  await close();
  await open("12301");
  await expectOwner("12301");
  assert.deepEqual(await page.evaluate(() => window.lookups), [
    "12300",
    "12301",
    "12300",
  ]);
});

test("social timeout persists, stops a late Pixiv response, and permits manual refresh when automatic lookup is off", async (t) => {
  const page = await fixture(t);
  if (!page) return;
  await page.setViewportSize({ width: 360, height: 810 });
  const settings = page.locator(".bar .agent-link");
  const connections = page.locator("#tab-connections");
  const auto = page.getByLabel("自动查找社交媒体链接");
  const timeout = page.getByLabel("社交链接查找超时");
  await settings.click();
  await connections.click();
  assert.equal(await timeout.inputValue(), "0");
  assert.ok(await auto.isChecked());
  await timeout.selectOption("3");
  await auto.uncheck();
  await page.getByText(/仍可在摊位详情点/).waitFor();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.reload();
  await settings.click();
  await connections.click();
  assert.equal(await timeout.inputValue(), "3");
  assert.equal(await auto.isChecked(), false);
  await page.locator(".settings-title button").first().click();
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .click();
  await page.locator('article[data-web-id="12300"] .cg-open').click();
  const sheet = page.locator("dialog[open].booth-sheet");
  const refresh = sheet.getByRole("button", { name: "刷新链接" });
  await refresh.waitFor();
  assert.deepEqual(await page.evaluate(() => window.profileReads), []);
  await refresh.click();
  await page.waitForFunction(() => !!window.finishFirst);
  assert.equal(await page.evaluate(() => window.timeoutSeconds), 3);
  const direct = sheet.locator('a[href="https://www.pixiv.net/users/12300"]');
  await direct.waitFor();
  const warning = sheet.getByText(/社交链接查找超时/);
  await warning.waitFor();
  assert.ok(await page.evaluate(() => window.firstSignal.aborted));
  assert.ok(await direct.isVisible());
  await refresh.click();
  await sheet.locator('a[href="https://x.com/author12300"]').waitFor();
  await warning.waitFor({ state: "hidden" });
  await page.evaluate(() => window.finishFirst());
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  assert.equal(
    await sheet.locator('a[href="https://x.com/outdated"]').count(),
    0,
  );
  assert.deepEqual(await page.evaluate(() => window.profileReads), [
    "12300",
    "12300",
  ]);
});

test("automatic social lookup waits beyond eight seconds when a longer timeout is selected", async (t) => {
  const page = await fixture(t);
  if (!page) return;
  await page.locator(".bar .agent-link").click();
  await page.locator("#tab-connections").click();
  await page.getByLabel("社交链接查找超时").selectOption("15");
  await page.locator(".settings-title button").first().click();
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .click();
  await page.locator('article[data-web-id="12300"] .cg-open').click();
  await page.waitForFunction(() => !!window.finishFirst);
  assert.equal(await page.evaluate(() => window.timeoutSeconds), 15);
  await page.evaluate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 8250));
    window.finishFirst();
  });
  assert.equal(await page.evaluate(() => window.firstSignal.aborted), false);
  await page
    .locator('dialog[open].booth-sheet a[href="https://x.com/outdated"]')
    .waitFor();
});

test("an automatic map lookup cancels the pending official read at the chosen deadline", async (t) => {
  const page = await fixture(t);
  if (!page) return;
  await page.locator(".bar .agent-link").click();
  await page.locator("#tab-connections").click();
  await page.getByLabel("社交链接查找超时").selectOption("3");
  await page.locator(".settings-title button").first().click();
  await page.evaluate(() => {
    const bridge = window.webkit.messageHandlers.cmcompSession;
    const original = bridge.postMessage;
    bridge.postMessage = async (message) => {
      if (message.input?.target?.profileId) {
        window.pendingId = message.id;
        return new Promise((resolve) => {
          window.finishOfficial = resolve;
        });
      }
      if (message.cancel && message.cancel === window.pendingId) {
        window.cancelled = true;
        window.finishOfficial({ status: "idle" });
      }
      return original(message);
    };
  });
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .click();
  const card = page.locator('article[data-web-id="12300"]');
  await card.hover();
  await card.locator(".cg-locate").click();
  await page
    .locator(".cv-info")
    .getByText("查找超时，请在摊位详情刷新链接。")
    .waitFor();
  assert.ok(await page.evaluate(() => window.cancelled));
  assert.deepEqual(await page.evaluate(() => window.lookups), []);
});
