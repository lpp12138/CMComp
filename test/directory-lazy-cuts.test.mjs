import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("a restored directory opens only mounted cuts and keeps them across detail navigation", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const { output } = await build({
    logLevel: "error",
    envFile: false,
    build: { write: false },
  });
  const assets = new Map(output.map((file) => ["/" + file.fileName, file]));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const origin = "http://127.0.0.1:4512";
  const page = await browser.newPage({
    viewport: { width: 1366, height: 850 },
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
    const file = assets.get(url.pathname === "/" ? "/index.html" : url.pathname);
    if (!file) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: file.code || file.source,
      contentType: file.fileName.endsWith(".js")
        ? "text/javascript"
        : "text/" + file.fileName.split(".").pop(),
    });
  });
  await page.goto(origin + "/?event=C109");
  await page.locator(".cv-find input").waitFor();
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("cmcomp-personal", 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const cut = await new Promise((resolve) => canvas.toBlob(resolve));
    const tx = db.transaction(["workspace", "images"], "readwrite");
    const images = tx.objectStore("images");
    const ids = Array.from({ length: 1200 }, (_, i) => String(10000 + i));
    const booths = ids.map((webId, i) => {
      images.put(cut, webId);
      return {
        id: "id" + i, webId, name: "Demo " + i, day: 1,
        hall: "东1", space: "ア16a", genre: "Demo", catalog: true,
        cutIds: [webId],
      };
    });
    tx.objectStore("workspace").put({ event: "C109", maps: {}, items: [], booths }, "C109");
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    const url = "https://webcatalog.circle.ms/circle/list";
    const ends = Array.from({ length: 12 }, (_, i) => (i + 1) * 100);
    sessionStorage["cmcomp.lastScreen"] = JSON.stringify({
      url, ids, pageEnds: ends, through: ids.length, more: false,
      order: { url, ids, ends, pageSize: 100 },
    });
  });
  await page.addInitScript(() => {
    const create = URL.createObjectURL;
    window.openedCuts = 0;
    URL.createObjectURL = (blob) => {
      if (blob.type === "image/png") window.openedCuts++;
      return create.call(URL, blob);
    };
  });
  await page.reload();
  await page.getByRole("button", { name: "社团列表", exact: true }).first().click();
  const ready = (i) => page.waitForFunction((id) =>
    document.querySelector('[data-cut-id="id' + id + '"] img')?.naturalWidth === 1, i);
  await ready(0);
  const count = () => page.evaluate(() => window.openedCuts);
  const initial = await count();
  assert.ok(initial > 0 && initial < 240, "initial cut URLs: " + initial);
  await page.evaluate(() => {
    // WebKit may lay out an empty window during React's replacement commit.
    // Force the same intermediate layout here, even on Chromium.
    const grid = document.querySelector(".cg-window");
    const remove = grid.removeChild;
    window.firstHeight = grid.offsetHeight;
    grid.removeChild = function (node) {
      const removed = remove.call(this, node);
      if (!this.childElementCount) window.emptyHeight = this.offsetHeight;
      return removed;
    };
    scrollTo(0, document.body.scrollHeight);
  });
  await ready(1199);
  const heights = await page.evaluate(() => [window.firstHeight, window.emptyHeight]);
  assert.equal(heights[1], heights[0], "grid height during window replacement");
  const end = await count();
  assert.ok(end > initial && end < 480, "URLs after jump: " + end);
  await page.locator('[data-cut-id="id1199"] .cg-open').click();
  await page.locator("dialog[open]").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").waitFor({ state: "hidden" });
  await ready(1199);
  assert.equal(await count(), end);
  assert.deepEqual(errors, []);
  t.diagnostic("Initial cut URLs " + initial + ", after jump and return " + end);
});
