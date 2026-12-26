import assert from "node:assert/strict";
import test from "node:test";
import { build } from "vite";

test("large map sidebars retain selected booth and hide without mounting thousands of entries", async (t) => {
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
  const { output } = await build({
    logLevel: "error",
    envFile: false,
    build: { write: false },
  });
  const assets = new Map(output.map((file) => ["/" + file.fileName, file]));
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
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
    const file = assets.get(
      url.pathname === "/" ? "/index.html" : url.pathname,
    );
    if (!file) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: file.code || file.source,
      contentType: file.fileName.endsWith(".js")
        ? "text/javascript"
        : "text/" + file.fileName.split(".").pop(),
    });
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(origin + "/?event=C109");
  await page.locator(".cv-find input").waitFor();
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("cmcomp-personal", 1);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("workspace", "readwrite");
          tx.objectStore("workspace").put(
            {
              event: "C109",
              maps: {},
              items: [],
              booths: Array.from({ length: 3200 }, (_, i) => ({
                id: "id" + i,
                name: "fixture " + i,
                hall: "东1",
                day: 1,
                space: "ア" + ((i % 50) + 1) + "a",
                note: i % 2 === 0 ? "note" : "",
                marked: false,
              })),
            },
            "C109",
          );
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );
  await page.reload();
  const list = page.locator("#map-list .rows");
  const chosen = page.locator("#map-list .entry.chosen");
  const frame = () =>
    page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
        ),
    );
  const mounted = list.locator(".entry");
  const bounded = async () => {
    const n = await mounted.count();
    assert.ok(n > 0 && n < 50, "mounted rows: " + n);
  };
  const find = (n) =>
    mounted.filter({ has: page.getByText("fixture " + n, { exact: true }) });
  await find(0).waitFor();
  await bounded();
  assert.equal(
    await page.locator("#map-list .sectiontitle span").innerText(),
    "3200",
  );
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight * 0.65));
  await frame();
  await bounded();
  const mid = await list.evaluate((el) => {
    const bounds = el.getBoundingClientRect();
    const entry = [...el.querySelectorAll(".entry")].find(
      (e) =>
        e.getBoundingClientRect().top > bounds.top &&
        e.getBoundingClientRect().bottom < bounds.bottom,
    );
    return Number(entry?.querySelector("strong")?.textContent.split(" ")[1]);
  });
  assert.ok(mid >= 1900 && mid <= 2200);
  await find(mid).locator(".row").click();
  await page.locator("dialog[open]").first().waitFor();
  await page.keyboard.press("Escape");
  await chosen.getByText("fixture " + mid, { exact: true }).waitFor();
  await find(mid).locator(".fav").click();
  await find(mid).locator('.fav[aria-label="取消星标"]').waitFor();
  const before = await list.evaluate((el) => el.scrollTop);
  await page.locator(".toggle-map-list").click();
  assert.equal(await mounted.count(), 0);
  await page.locator(".toggle-map-list").click();
  await chosen.getByText("fixture " + mid, { exact: true }).waitFor();
  await bounded();
  assert.ok(
    Math.abs(before - (await list.evaluate((el) => el.scrollTop))) < 50,
  );
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await find(3199).waitFor();
  await bounded();
  await page.locator("#map-list input[type=search]").fill("fixture 1234");
  await find(1234).waitFor();
  assert.equal(await mounted.count(), 1);
  await find(1234).locator(".aim").click();
  await chosen.getByText("fixture 1234", { exact: true }).waitFor();
  await bounded();
  await page.setViewportSize({ width: 390, height: 844 });
  await frame();
  await page.evaluate(() =>
    window.scrollTo(0, document.body.scrollHeight * 0.6),
  );
  await frame();
  await bounded();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await find(3199).waitFor();
  await bounded();
  assert.deepEqual(errors, []);
});
