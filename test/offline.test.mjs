import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";

async function serve(t, handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return "http://127.0.0.1:" + server.address().port;
}

async function openBrowser(t) {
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
  return browser;
}

for (const scope of ["/", "/CMComp/"]) {
  test(
    "retiring the old worker removes only its shell at " + scope,
    async (t) => {
      const browser = await openBrowser(t);
      if (!browser) return;
      let script =
        'self.addEventListener("activate", e => e.waitUntil(self.clients.claim()))';
      const host = await serve(t, (req, res) => {
        if (req.url === scope + "sw.js") {
          res.setHeader("Content-Type", "text/javascript");
          res.setHeader("Cache-Control", "no-store");
          res.end(script);
        } else {
          res.setHeader("Content-Type", "text/html");
          res.end('<input value="initial">');
        }
      });
      const page = await browser.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(host + scope);
      const keep = [
        "cmcomp-shell-/other/:a",
        "cmcomp-images-v1:" + scope,
        "cmcomp-images-v1:" + scope + ".C110",
      ];
      const legacy = "cmcomp-shell-0123456789ab";
      if (scope !== "/") keep.push(legacy);
      const drop = [
        "cmcomp-shell-" + scope + ":a",
        "cmcomp-shell-" + scope + ":b",
      ];
      if (scope === "/") drop.push(legacy);
      await page.evaluate(
        async (names) => {
          await Promise.all(names.map((name) => caches.open(name)));
          await navigator.serviceWorker.register("./sw.js");
          await navigator.serviceWorker.ready;
        },
        [...keep, ...drop],
      );
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await page.fill("input", "unsaved");
      script = readFileSync("public/sw.js", "utf8");
      await page.evaluate(async () =>
        (await navigator.serviceWorker.ready).update(),
      );
      await t.waitFor(
        async () => {
          assert.equal(
            await page.evaluate(
              async () =>
                (await navigator.serviceWorker.getRegistrations()).length,
            ),
            0,
          );
        },
        { timeout: 8000 },
      );
      assert.equal(await page.inputValue("input"), "unsaved");
      assert.deepEqual(
        (await page.evaluate(() => caches.keys())).sort(),
        keep.sort(),
      );
      await page.reload();
      assert.equal(
        await page.evaluate(() => navigator.serviceWorker.controller),
        null,
      );
    },
  );
}

test("library, details and explicit downloads reuse a legacy menu without the retired worker", async (t) => {
  const browser = await openBrowser(t);
  if (!browser) return;
  const { build } = await import("vite");
  const { output } = await build({
    logLevel: "error",
    envFile: false,
    build: { write: false },
  });
  const files = new Map(output.map((f) => ["/" + f.fileName, f]));
  const host = await serve(t, (req, res) => {
    if (req.url.startsWith("/api/")) {
      res.setHeader("Content-Type", "application/json");
      return res.end("{}");
    }
    const file = files.get(req.url === "/" ? "/index.html" : req.url);
    if (!file) {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader(
      "Content-Type",
      file.fileName.endsWith(".js")
        ? "text/javascript"
        : "text/" + file.fileName.split(".").pop(),
    );
    res.end(file.code || file.source);
  });
  const page = await browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
    viewport: { width: 1280, height: 800 },
  });
  page.setDefaultTimeout(8000);
  const external = [];
  await page.route("**/*", (r) => {
    if (
      r
        .request()
        .url()
        .startsWith(host + "/")
    )
      return r.continue();
    external.push(r.request().url());
    return r.abort();
  });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "onLine", { value: false }),
  );
  await page.goto(host);
  await page.locator(".cv-find").waitFor();
  await page.evaluate(async () => {
    const url = "https://example.org/menu.png";
    const cache = await caches.open("cmcomp-images-v1:/");
    const canvas = document.createElement("canvas");
    canvas.width = 100;
    const blob = await new Promise((resolve) => canvas.toBlob(resolve));
    await cache.put(url, new Response(blob));
    const open = indexedDB.open("cmcomp-personal", 1);
    await new Promise((resolve) => (open.onsuccess = resolve));
    const db = open.result,
      tx = db.transaction("workspace", "readwrite");
    tx.objectStore("workspace").put(
      {
        event: "C109",
        maps: {},
        items: [],
        booths: [
          {
            id: "sample",
            name: "Test Menu",
            day: 1,
            hall: "东1",
            space: "イ29a",
            marked: true,
            imageUrl: url,
          },
        ],
      },
      "C109",
    );
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
  });
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const check = async () => {
    await page.reload();
    await button("品书库").click();
    await page.waitForFunction(
      () => document.querySelector(".gallery .entry img")?.naturalWidth === 100,
    );
    await page
      .locator(".entry strong")
      .filter({ hasText: "Test Menu" })
      .first()
      .click();
    await page.waitForFunction(
      () =>
        document.querySelector("dialog[open] img.poster")?.naturalWidth === 100,
    );
    await page.keyboard.press("Escape");
  };
  await check();
  await page.locator(".bar .agent-link").click();
  await page.locator("#tab-cache").click();
  await page.setViewportSize({ width: 320, height: 680 });
  await page.getByText("清单与图片", { exact: true }).click();
  await button("下载缺少的图片").click();
  await page.getByText("离线资料已备妥", { exact: true }).waitFor();
  assert.ok(
    await page
      .locator("#panel-cache")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await button("清空图片缓存").click();
  await page.getByText("图片缓存已清空", { exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => caches.has("cmcomp-images-v1:/")),
    false,
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await check();
  assert.ok(!external.includes("https://example.org/menu.png"));
});
