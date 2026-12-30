import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("opening a circle paints its official links before Pixiv enrichment and retains X and Skeb on reopen", async (t) => {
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
  const enrichment = Promise.withResolvers();
  t.after(async () => {
    enrichment.resolve();
    await browser.close();
  });
  const origin = "http://127.0.0.1:4317";
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(6500);
  const direct = [
    "https://www.pixiv.net/member.php?id=777",
    "https://www.melonbooks.co.jp/circle/index.php?circle_id=55",
  ];
  const extra = ["https://x.com/fixture", "https://skeb.jp/@fixture"];
  const requests = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/agent/info")
      return route.fulfill({ json: { modelTools: true } });
    if (url.pathname === "/api/agent/public-profile") {
      requests.push([request.method(), request.postDataJSON()]);
      await enrichment.promise;
      return route.fulfill({ json: { links: extra } });
    }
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
  await page.addInitScript((socialUrls) => {
    window.cmcompNativeLinks = true;
    window.cmcompMacBridgeVersion = 2;
    window.profileIds = [];
    const rows = Array.from({ length: 100 }, (_, i) => ({
      webId: String(11000 + i),
      day: 1,
      space: "ケ" + (1 + Math.floor(i / 2)) + (i % 2 ? "b" : "a"),
      name: "Mock " + i,
      favoriteColor: 0,
      revision: "v1",
      // Scrolling past already-known Pixiv profiles must not enumerate
      // them. The selected booth starts without a single social link.
      ...(i !== 46 && {
        socialUrls: ["https://www.pixiv.net/users/" + (1000 + i)],
      }),
    }));
    async function postMessage({ input, slot, cancel }) {
      if (cancel) return true;
      if (slot === "artwork") {
        await new Promise(resolve => { window.releaseArtwork = resolve; });
        window.artworkFinished = true;
        return { status: "empty", rows: [] };
      }
      const webId = input?.target?.profileId;
      if (webId) {
        window.profileIds.push(webId);
        const booth = rows.find((row) => row.webId === webId);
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
  }, direct);
  await page.goto(origin);
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .click();
  const card = page.locator('article[data-web-id="11046"] .cg-open');
  await card.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => scrollY > 0);
  assert.deepEqual(await page.evaluate(() => window.profileIds), []);
  assert.deepEqual(requests, []);
  const sheet = page.locator("dialog[open].booth-sheet");
  const link = (href) => sheet.locator('.mr-links a[href="' + href + '"]');
  const lookup = page.waitForRequest(origin + "/api/agent/public-profile");
  await card.click();
  // Hold Pixiv's response until both first-party links have painted.
  await Promise.all([lookup, ...direct.map((href) => link(href).waitFor())]);
  // Simulate a hung card download. Official links and the enrichment
  // request must reach the UI before the image reader is released.
  await page.waitForFunction(() => !!window.releaseArtwork);
  assert.equal(await page.evaluate(() => !!window.artworkFinished), false);
  await page.evaluate(() => window.releaseArtwork());
  assert.deepEqual(requests, [["POST", { pixivId: "777" }]]);
  for (const href of extra) assert.equal(await link(href).count(), 0);
  enrichment.resolve();
  for (const href of [...direct, ...extra]) await link(href).waitFor();
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  await card.click();
  for (const href of [...direct, ...extra]) await link(href).waitFor();
  assert.deepEqual(await page.evaluate(() => window.profileIds), ["11046"]);
  assert.equal(requests.length, 1);
  // Check the persisted owner independently of the still-mounted sheet.
  const enrichedIds = await page.evaluate(
    (links) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("cmcomp-personal");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db
            .transaction("workspace")
            .objectStore("workspace")
            .get("C109");
          get.onerror = () => reject(get.error);
          get.onsuccess = () =>
            resolve(
              get.result.booths
                .filter((b) => links.some((url) => b.socialUrls?.includes(url)))
                .map((b) => b.webId),
            );
          db.close();
        };
      }),
    extra,
  );
  assert.deepEqual(enrichedIds, ["11046"]);
});
