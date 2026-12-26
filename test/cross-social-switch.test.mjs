import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("switching between namesakes at a shared desk cancels late Pixiv links and allows retry", async (t) => {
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
    window.cmcompDetailReader = true;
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
      const { pixivId } = JSON.parse(init.body);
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
