import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { preview } from "vite";

test("circle cards open details before zooming either AB image and dismiss only the topmost dialog", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (
    !chromium ||
    !existsSync(chromium.executablePath()) ||
    !existsSync("dist/index.html")
  )
    return t.skip("Build the desktop client and install Chromium first");
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const origin = server.resolvedUrls.local[0];
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1280, height: 840 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "onLine", { value: false }),
  );
  await page.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (!url.href.startsWith(origin)) return r.abort();
    if (url.pathname.startsWith("/api/")) return r.fulfill({ json: {} });
    if (url.pathname === "/cut.svg")
      return r.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="blue"/></svg>',
      });
    return r.continue();
  });
  await page.goto(origin);
  await page.locator(".cv-find").waitFor();
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("cmcomp-personal", 1);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("workspace", "readwrite");
          tx.objectStore("workspace").put(
            {
              event: "C109",
              maps: {},
              items: [],
              booths: [
                {
                  id: "sample",
                  name: "Blue Garden",
                  space: "ケ54ab",
                  hall: "东1",
                  day: 1,
                  marked: true,
                  thumbnailUrl: "/cut.svg?a",
                  secondThumbnailUrl: "/cut.svg?b",
                  imageUrl: "/cut.svg?menu",
                },
              ],
            },
            "C109",
          );
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
        request.onerror = () => reject(request.error);
      }),
  );
  await page.reload();
  await page.getByRole("button", { name: "社团列表", exact: true }).click();
  const sheet = page.locator("dialog.booth-sheet[open]");
  const zoom = page.locator("dialog.mr-zoom[open]");
  const card = page.locator(".cg-card").filter({ hasText: "Blue Garden" });
  await card.locator(".cg-images img").nth(1).click();
  await sheet.waitFor();
  assert.equal(await zoom.count(), 0);
  await sheet.locator(".detail .art img").nth(1).click();
  await zoom.waitFor();
  const photo = zoom.locator("img");
  await photo.evaluate((img) => img.decode());
  assert.equal(await photo.getAttribute("src"), "/cut.svg?b");
  await page.keyboard.press("ArrowLeft");
  await zoom.locator('img[src="/cut.svg?a"]').waitFor();
  assert.equal(
    await zoom.evaluate((el) => el.contains(document.activeElement)),
    true,
  );
  await page.keyboard.press("ArrowRight");
  await zoom.locator('img[src="/cut.svg?b"]').waitFor();
  await photo.click();
  assert.equal(await zoom.isVisible(), true);
  await page.keyboard.press("Escape");
  await zoom.waitFor({ state: "hidden" });
  assert.equal(await sheet.count(), 1);
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden" });
  await card.locator(".cg-images img").first().click();
  await sheet.waitFor();
  assert.equal(await zoom.count(), 0);
  await sheet.locator(".detail .art img").first().click();
  await zoom.waitFor();
  await zoom.locator(".mr-zoom-bar button").last().click();
  await zoom.waitFor({ state: "hidden" });
  assert.match(await sheet.locator(".detail").innerText(), /Blue Garden/);
  async function dismissInMargin() {
    const menu = zoom.locator('img[src="/cut.svg?menu"]');
    await menu.waitFor();
    await menu.evaluate((img) => img.decode());
    const box = await zoom.locator(".mr-zoom-pane").boundingBox();
    await page.mouse.click(box.x + 8, box.y + box.height / 2);
    await zoom.waitFor({ state: "hidden" });
  }
  await sheet.locator(".poster").click();
  await dismissInMargin();
  const bounds = await sheet.boundingBox();
  assert.ok(bounds.x > 10);
  await page.mouse.click(bounds.x / 2, bounds.y + bounds.height / 2);
  await sheet.waitFor({ state: "hidden" });
  assert.equal(await card.isVisible(), true);
  const mode = page.locator(".wc-view select").first();
  await mode.selectOption("small");
  await card.locator(".cg-name").click();
  await sheet.waitFor();
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden" });
  await mode.selectOption("list");
  await page.locator(".dir-main .art img").first().click();
  await sheet.waitFor();
  assert.equal(await zoom.count(), 0);
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "品书库", exact: true }).click();
  await page.locator(".gallery .art img").click();
  await sheet.waitFor();
  assert.equal(await zoom.count(), 0);
  assert.match(await sheet.locator(".detail").innerText(), /Blue Garden/);
  await sheet.locator(".poster").click();
  await dismissInMargin();
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden" });
  await page
    .locator(".gallery .entry strong")
    .filter({ hasText: "Blue Garden" })
    .first()
    .click();
  await sheet.getByRole("button", { name: "编辑", exact: true }).click();
  const edit = page.locator("dialog[open]");
  const field = edit.locator('input[name="name"]');
  await field.fill("Draft");
  let prompt;
  page.once("dialog", async (d) => {
    prompt = d.type();
    await d.dismiss();
  });
  const rect = await edit.boundingBox();
  await page.mouse.click(rect.x / 2, rect.y + rect.height / 2);
  assert.equal(prompt, "confirm");
  assert.ok(await edit.isVisible());
  assert.equal(await field.inputValue(), "Draft");
  assert.deepEqual(errors, []);
});
