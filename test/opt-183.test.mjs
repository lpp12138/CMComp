import assert from "node:assert/strict";
import test from "node:test";
import { build } from "vite";

test("menu grid windows whole rows, loads visible covers and restores the same card", async (t) => {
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
    cacheDir: "output/vite-opt-183",
    build: { write: false, outDir: "output/opt-183" },
  });
  const assets = new Map(output.map((file) => ["/" + file.fileName, file]));
  const origin = "http://127.0.0.1:4183";
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(15000);
  const covers = new Set();
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/covers/")) {
      covers.add(url.pathname);
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"></svg>',
      });
    }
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
              booths: Array.from({ length: 1000 }, (_, i) => ({
                id: "id" + i,
                name: "fixture " + i,
                hall: "东1",
                day: 1,
                space: "ア" + ((i % 50) + 1) + "a",
                note: i % 2 === 0 ? "note" : "",
                thumbnailUrl: location.origin + "/covers/" + i,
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
  const open = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await open("品书库");
  const cards = page.locator(".gallery .entry");
  await cards.first().waitFor();
  await page.waitForFunction(
    () => document.querySelector(".gallery img")?.naturalWidth === 80,
  );
  const count = await cards.count();
  assert.ok(count < 100, "mounted cards: " + count);
  const initialCovers = covers.size;
  assert.ok(initialCovers > 0 && initialCovers < count);
  assert.equal(covers.has("/covers/999"), false);
  const frame = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
        ),
    );
  const anchor = () =>
    page.evaluate(() => {
      const card = Array.from(
        document.querySelectorAll(".gallery .entry"),
      ).find((el) => el.getBoundingClientRect().bottom > 0);
      return { id: card.dataset.cutId, top: card.getBoundingClientRect().top };
    });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
  await frame();
  const mark = await anchor();
  async function checkPosition() {
    const actual = await anchor();
    assert.equal(actual.id, mark.id);
    assert.ok(
      Math.abs(actual.top - mark.top) <= 2,
      JSON.stringify({ mark, actual }),
    );
  }
  t.diagnostic(JSON.stringify({ count, initialCovers, mark }));
  const current = page.locator('[data-cut-id="' + mark.id + '"]');
  await current.evaluate((el) => {
    const prev = Array.from(document.querySelectorAll(".gallery .entry"))
      .filter((item) => item.getBoundingClientRect().bottom <= 0)
      .at(-1);
    prev.style.minHeight = prev.offsetHeight + 135 + "px";
  });
  await frame();
  await checkPosition();
  await open("购买清单");
  await open("品书库");
  await frame();
  await checkPosition();
  await page.setViewportSize({ width: 390, height: 800 });
  await frame();
  const mobileTop = await current.evaluate(
    (el) => el.getBoundingClientRect().top,
  );
  assert.ok(
    Math.abs(mobileTop - mark.top) < 2,
    JSON.stringify({ mark, mobileTop }),
  );
  const visible = await cards.evaluateAll((items) =>
    items
      .filter((el) => {
        const y = el.getBoundingClientRect().top;
        return y > 80 && y < 630;
      })
      .map((el) => ({
        id: el.dataset.cutId,
        left: el.getBoundingClientRect().left,
      })),
  );
  assert.equal(new Set(visible.map((el) => el.left)).size, 2);
  const target = visible[1].id;
  const card = page.locator('[data-cut-id="' + target + '"]');
  await card.locator("strong").click();
  await page
    .locator("dialog[open] .detail")
    .getByText("fixture " + target.slice(2), { exact: true })
    .first()
    .waitFor();
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await frame();
  assert.ok((await cards.count()) < 50);
  const last = cards.last();
  assert.equal(await last.getAttribute("data-cut-id"), "id999");
  assert.ok((await last.boundingBox()).y < 800);
  await page.waitForFunction(
    () =>
      document.querySelector('[data-cut-id="id999"] img')?.naturalWidth === 80,
  );
  assert.ok(covers.has("/covers/999"));
  assert.deepEqual(errors, []);
});
