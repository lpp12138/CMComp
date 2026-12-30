import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("map preview and detail sheet share a single social read, while leaving a circle cancels it", async (t) => {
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
  page.setDefaultTimeout(5000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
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
    window.operations = [];
    const rows = ["a", "b"].map((side, index) => ({
      webId: String(10000 + index),
      name: "Mock " + side,
      day: 1,
      space: "ケ54" + side,
      revision: "v1",
      favoriteColor: 0,
    }));
    const pending = new Map();
    async function postMessage({ cancel, id, input, slot }) {
      if (cancel) {
        const request = pending.get(cancel);
        if (request) {
          window.operations.push(["abort", request.webId]);
          pending.delete(cancel);
          request.resolve({ status: "idle" });
        }
        return true;
      }
      const webId = input.target?.profileId;
      if (webId) {
        if (window.failOnce) {
          window.failOnce = false;
          window.operations.push(["fail", webId]);
          return { status: "empty", rows: [] };
        }
        window.operations.push(["read", webId]);
        return new Promise((resolve) => pending.set(id, { webId, resolve }));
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
    window.finishSocial = () => {
      for (const [id, { webId, resolve }] of pending) {
        const booth = rows.find((row) => row.webId === webId);
        resolve({
          status: "ready",
          rows: [
            {
              ...booth,
              socialUrls: [
                "https://x.com/mock" + webId,
                "https://www.pixiv.net/users/" + webId,
              ],
            },
          ],
        });
        pending.delete(id);
      }
    };
  });
  await page.goto(origin);
  const directory = page
    .getByRole("button", { name: "社团列表", exact: true })
    .first();
  await directory.click();
  const card = (id) => page.locator('article[data-web-id="' + id + '"]');
  await card("10001").hover();
  await card("10001").locator(".cg-locate").click();
  const preview = page
    .locator(".cv-info .cv-circle")
    .filter({ hasText: "Mock b" });
  const sheet = page.locator("dialog[open].booth-sheet");
  await page.waitForFunction(() => window.operations.length > 0);
  const waitForPaint = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  const onlyOneRead = async () => {
    await waitForPaint();
    assert.deepEqual(await page.evaluate(() => window.operations), [
      ["read", "10001"],
    ]);
  };
  await preview.locator("button").first().click();
  await sheet.waitFor();
  await onlyOneRead();
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  await onlyOneRead();
  await preview.locator("button").first().click();
  await sheet.waitFor();
  await onlyOneRead();
  await page.evaluate(() => window.finishSocial());
  const link = '.mr-links a[href="https://x.com/mock10001"]';
  await sheet.locator(link).waitFor();
  await page.keyboard.press("Escape");
  await preview.locator(link).waitFor();
  await directory.click();
  await card("10000").locator(".cg-open").click();
  await sheet.waitFor();
  await page.waitForFunction(() => window.operations.length === 2);
  assert.equal(await sheet.locator(link).count(), 0);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.operations.length === 3);
  assert.deepEqual(await page.evaluate(() => window.operations), [
    ["read", "10001"],
    ["read", "10000"],
    ["abort", "10000"],
  ]);

  // Close the sheet between a real IndexedDB commit and its acknowledgement.
  // The next open hits the one-minute profile cache, so the link must come
  // from the refreshed workspace even though the old view was cancelled.
  const openA = () => card("10000").locator(".cg-open").click();
  await openA();
  await sheet.waitFor();
  await page.waitForFunction(() => window.operations.length === 4);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (state, ...args) {
      if (
        this.name === "workspace" &&
        state.booths.some((b) =>
          b.socialUrls?.includes("https://www.pixiv.net/users/10000"),
        )
      ) {
        IDBObjectStore.prototype.put = put;
        const tx = this.transaction;
        const done = tx.oncomplete;
        tx.oncomplete = (event) => {
          window.acknowledgeSocial = () => done.call(tx, event);
        };
      }
      return put.call(this, state, ...args);
    };
    window.finishSocial();
  });
  await page.waitForFunction(() => !!window.acknowledgeSocial);
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  await waitForPaint();
  await page.evaluate(() => window.acknowledgeSocial());
  await openA();
  await sheet
    .locator('.mr-links a[href="https://www.pixiv.net/users/10000"]')
    .waitFor();
  assert.equal(await sheet.locator(link).count(), 0);
  assert.deepEqual(await page.evaluate(() => window.operations.slice(3)), [
    ["read", "10000"],
  ]);

  // A manual read must bypass the successful one-minute cache.
  const refresh = sheet.getByRole("button", { name: "刷新链接" });
  await refresh.click();
  await page.waitForFunction(() => window.operations.length === 5);
  await page.evaluate(() => window.finishSocial());
  await page.waitForFunction(
    () => !document.querySelector(".mr-refresh-links").disabled,
  );
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  await page.evaluate(() =>
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    }),
  );
  await card("10001").locator(".cg-open").click();
  await sheet.waitFor();
  await waitForPaint();
  // Delay an explicit refresh while obscured, then emulate an empty
  // profile response. Keep the prior links and make retry possible.
  await page.evaluate(() => {
    window.failOnce = true;
  });
  await refresh.click();
  await waitForPaint();
  const before = await page.evaluate(() => window.operations.length);
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await sheet.getByRole("button", { name: "刷新链接" }).waitFor();
  await waitForPaint();
  await sheet.getByText("未能核对官网链接，请重试").waitFor();
  assert.equal(await page.evaluate(() => window.operations.length), before + 1);
  await sheet.locator(link).waitFor();
  await refresh.click();
  await page.waitForFunction(
    (count) => window.operations.length === count + 2,
    before,
  );
  await page.evaluate(() => window.finishSocial());
  await sheet
    .getByText("未能核对官网链接，请重试")
    .waitFor({ state: "detached" });
});
