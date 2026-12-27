import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { preview } from "vite";

test("Reader keeps the selected booth through rotation, slow loads and retry", async (t) => {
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
  let fail = true;
  const wait = Promise.withResolvers();
  await page.route("**/poster.svg?*", async (r) => {
    if (r.request().url().endsWith("side=e")) await wait.promise;
    if (fail && r.request().url().endsWith("side=f")) return r.abort();
    return r.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="orange"/></svg>',
    });
  });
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
              booths: ["a", "b", "c", "d", "e", "f"].map((side, index) => ({
                id: side,
                name: "Circle " + side,
                space: "ケ" + (54 + index) + "a",
                hall: "东1",
                day: 1,
                marked: true,
                imageUrl: "/poster.svg?side=" + side,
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
  await cards.last().waitFor();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  const current = page.locator(".mr-story[aria-current=true]");
  const aligned = () =>
    page.waitForFunction(() => {
      const story = document.querySelector(".mr-story[aria-current=true]");
      return (
        story?.ariaLabel === "Circle d" &&
        Math.abs(story.offsetTop - story.parentElement.scrollTop) < 2
      );
    });
  await aligned();
  for (const viewport of [
    { width: 320, height: 700 },
    { width: 667, height: 375 },
  ]) {
    await page.setViewportSize(viewport);
    await aligned();
  }
  // A nonzero reading offset can exceed the height of the landscape card.
  await page.setViewportSize({ width: 320, height: 700 });
  await aligned();
  const oldOffset = await current.evaluate(async (card) => {
    const pane = card.parentElement;
    pane.scrollTop = card.offsetTop + card.offsetHeight - 110;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    return pane.scrollTop - card.offsetTop;
  });
  await page.setViewportSize({ width: 667, height: 375 });
  await page.waitForFunction((offset) => {
    const card = document.querySelector(".mr-story[aria-current=true]");
    const pane = card.parentElement;
    const top = pane.scrollTop - card.offsetTop;
    const line = Math.min(96, pane.clientHeight * 0.25);
    return (
      card.ariaLabel === "Circle d" &&
      top > 0 &&
      top + line < card.offsetHeight &&
      offset + line > card.offsetHeight
    );
  }, oldOffset);
  await current.evaluate(
    (card) => (card.parentElement.scrollTop = card.offsetTop),
  );
  await aligned();
  await current.locator(".mr-enlarge").tap();
  const zoom = page.locator(".mr-zoom[open]");
  const loaded = (alt) =>
    page.waitForFunction((alt) => {
      const img = document.querySelector(".mr-zoom img");
      return img?.alt === alt && img.naturalWidth === 400;
    }, alt);
  await loaded("Circle d");
  await page.keyboard.press("+");
  try {
    await page.keyboard.press("ArrowRight");
    await zoom.locator('img[alt="Circle e"]').waitFor();
    assert.equal(
      await zoom.locator("img").evaluate((img) => img.naturalWidth),
      0,
    );
  } finally {
    wait.resolve();
  }
  await loaded("Circle e");
  await page.keyboard.press("ArrowRight");
  const retry = zoom.locator(".mr-zoom-error button");
  await retry.waitFor();
  await current.locator(".mr-poster span").waitFor();
  fail = false;
  await retry.tap();
  await loaded("Circle f");
  assert.equal(
    await zoom.locator("img").evaluate((img) => img.style.width),
    "150%",
  );
  await page.keyboard.press("Escape");
  await zoom.waitFor({ state: "hidden" });
  assert.equal(await current.getAttribute("aria-label"), "Circle f");
  await page.waitForFunction(
    () =>
      document.querySelector(".mr-story[aria-current=true] .mr-poster img")
        ?.naturalWidth === 400,
  );
});
