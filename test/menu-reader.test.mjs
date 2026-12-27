import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { preview } from "vite";

test("Adding items from a zoomed menu keeps the correct booth and scale on mobile", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  const outDir = "output/mobile";
  if (
    !chromium ||
    !existsSync(chromium.executablePath()) ||
    !existsSync(outDir + "/index.html")
  )
    return t.skip("Build the mobile client and install Chromium first");
  const server = await preview({
    mode: "mobile",
    build: { outDir },
    preview: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const origin = server.resolvedUrls.local[0];
  const page = await browser.newPage({
    locale: "en",
    viewport: { width: 320, height: 700 },
    hasTouch: true,
    isMobile: true,
  });
  page.setDefaultTimeout(6000);
  await page.route("**/*", (r) =>
    r.request().url().startsWith(origin) ? r.continue() : r.abort(),
  );
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "onLine", { value: false }),
  );
  await page.route("**/poster.svg?*", (r) =>
    r.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="orange"/></svg>',
    }),
  );
  await page.goto(origin);
  await page.locator(".cv-find").waitFor();
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("cmcomp-personal", 1);
        request.onsuccess = () => {
          const tx = request.result.transaction("workspace", "readwrite");
          tx.objectStore("workspace").put(
            {
              event: "C109",
              items: [],
              maps: {},
              booths: ["a", "b", "c"].map((side, index) => ({
                id: side,
                name: "Circle " + side,
                space: "ケ" + (54 + index) + "a",
                hall: "东1",
                day: 1,
                marked: true,
                menuUrl: side === "b" ? "https://example.org/post/b" : "",
                imageUrl: side === "b" ? "" : "/poster.svg?side=" + side,
              })),
            },
            "C109",
          );
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
        };
        request.onerror = () => reject(request.error);
      }),
  );
  await page.reload();
  await page.locator(".bar nav").getByRole("button", { name: "Menus", exact: true }).tap();
  await page.locator(".reader-switch button").nth(1).tap();
  const cards = page.locator(".mr-story");
  await page.setViewportSize({ width: 667, height: 375 });
  const left = await cards.first().boundingBox();
  const right = await cards.nth(1).boundingBox();
  assert.equal(left.y, right.y);
  assert.ok(left.x + left.width <= right.x);
  assert.ok((await cards.nth(2).boundingBox()).y >= left.y + left.height);
  for (const [key, name] of [
    ["ArrowRight", "b"],
    ["ArrowRight", "c"],
    ["ArrowLeft", "b"],
    ["ArrowLeft", "a"],
  ]) {
    await page.keyboard.press(key);
    await page
      .locator(`.mr-story[aria-current=true][aria-label="Circle ${name}"]`)
      .waitFor();
  }
  await page.setViewportSize({ width: 320, height: 700 });
  assert.ok(
    (await cards.nth(1).boundingBox()).y > (await cards.first().boundingBox()).y,
  );
  await cards.first().locator(".mr-poster img").tap();
  const sheet = page.locator("dialog.booth-sheet[open]");
  await sheet.waitFor();
  assert.match(await sheet.locator(".detail").innerText(), /Circle a/);
  assert.equal(await page.locator(".mr-zoom[open]").count(), 0);
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden" });
  await cards.first().locator(".mr-enlarge").tap();
  const zoom = page.locator(".mr-zoom[open]");
  await zoom.locator(".mr-zoom-bar button").nth(4).tap();
  await zoom.locator(".mr-zoom-bar button").nth(1).tap();
  assert.equal(await zoom.locator("strong").textContent(), "Circle b");
  const link = zoom.locator("a");
  assert.equal(await link.getAttribute("href"), "https://example.org/post/b");
  await link.tap({ trial: true });
  await page.keyboard.press("ArrowRight");
  assert.equal(await zoom.locator("strong").textContent(), "Circle c");
  assert.match(
    await zoom.locator(".mr-zoom-footer span").textContent(),
    /ケ56a/,
  );
  const image = zoom.locator("img");
  await page.waitForFunction(
    () => document.querySelector(".mr-zoom img")?.style.width === "150%",
  );
  assert.ok(
    await zoom.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth + 1 &&
        el.scrollHeight <= el.clientHeight + 1,
    ),
  );
  assert.match(
    await zoom.locator(".mr-zoom-footer button").innerText(),
    /Add items/,
  );
  await zoom.locator(".mr-zoom-footer button").tap();
  const form = page.locator("dialog[open]:not(.mr-zoom)");
  assert.equal(await form.locator("select[name=boothId]").inputValue(), "c");
  await form.locator(".batch-name input").first().fill("Book");
  await form.locator("button.primary[type=submit]").tap();
  await form.waitFor({ state: "hidden" });
  assert.equal(await image.evaluate((el) => el.style.width), "150%");
  await zoom.locator(".mr-zoom-bar button").last().tap();
  await page.locator(".mr-bar input").check();
  await page.locator(".mr-nav button").first().tap();
  await page.locator(".mr-nav button").first().tap();
  await page.keyboard.press("m");
  assert.equal(await page.locator(".mr-nav span").innerText(), "1 / 2");
  assert.equal(await page.locator(".mr-story .mr-name").first().innerText(), "Circle b");
  await page.locator(".bar nav").getByRole("button", { name: "Shopping", exact: true }).tap();
  const order = page.locator(".purchase-group");
  assert.match(await order.innerText(), /Circle c/);
  assert.match(await order.innerText(), /Book/);
});
