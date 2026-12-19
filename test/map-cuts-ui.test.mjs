import { mockCatalogExtension } from "./catalog-extension-fixture.mjs";
import { fillSearch } from "./search-input.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.mjs";

import { readFileSync } from "node:fs";
test("C109 map fetches unstarred cuts only after zoom, supports retry and distinguishes AB", async (t) => {
  if (!existsSync(new URL("../dist/index.html", import.meta.url)))
    return t.skip("Run npm run build first");
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium) {
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, headless: true });
        break;
      } catch {}
    }
  }
  if (!browser) return t.skip("Chrome / Chromium unavailable");

  const dir = await mkdtemp(join(tmpdir(), "cmcomp-map-ui-"));
  const app = createApp(dir, { CMCOMP_MODE: "combined" });
  t.after(async () => {
    await browser.close();
    const closed = once(app, "close");
    app.close();
    app.closeAllConnections();
    await closed;
    await rm(dir, { recursive: true, force: true });
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const base = "http://127.0.0.1:" + app.address().port;
  const errors = [];
  const page = await browser.newPage({
    viewport: { width: 1100, height: 865 },
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(6500);
  page.on("pageerror", (e) => errors.push(e.message));
  const img =
    "data:image/png;base64," +
    readFileSync(new URL("../public/icon-180.png", import.meta.url)).toString(
      "base64",
    );
  const calls = [];
  const row = (space, webId, n = 1) => ({
    day: 1,
    name: "Test " + space,
    space,
    webId,
    favoriteColor: 0,
    images: Array(n).fill(img),
  });
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", (route) => {
    const body = route.request().postDataJSON();
    if (body.action !== "mapCuts")
      return route.fulfill({ json: { status: "idle" } });
    if (body.profileId) {
      const webId = body.profileId;
      const side = webId === "1" ? "a" : "b";
      return route.fulfill({
        json: {
          status: "ready",
          rows: [
            {
              ...row("ケ54" + side, webId),
              socialUrls: [
                "https://x.com/circle_" + side,
                "https://pixiv.net/users/" + webId,
              ],
            },
          ],
        },
      });
    }
    calls.push(body);
    if (calls.length === 1) return route.fulfill({ json: { status: "login" } });
    return route.fulfill({
      json: {
        status: "ready",
        rows:
          body.block === "ケ"
            ? [
                row("ケ54a", "1"),
                row("ケ54b", "2"),
                row("ケ55ab", "3", 2),
                row("ケ53b", "4"),
              ]
            : [],
      },
    });
  });
  await page.goto(base + "/?event=C109");
  const input = page.locator(".cv-find input");
  await input.waitFor();
  await page.waitForTimeout(400);
  assert.equal(calls.length, 0);
  const hide = page.getByRole("button", { name: "收起摊位列表" });
  const reveal = page.getByRole("button", { name: "展开摊位列表" });
  const map = page.locator(".cm-venue");
  const width = (await map.boundingBox()).width;
  await hide.click();
  assert.equal(await page.locator("#map-list").isVisible(), false);
  assert.ok((await map.boundingBox()).width > width + 250);
  await page.reload();
  await reveal.click();
  assert.equal(await page.locator("#map-list").isVisible(), true);
  await fillSearch(input, "ケ54");
  await input.press("Enter");
  await page.locator("button:has(sup)").filter({ hasText: "图层" }).click();
  await page.getByRole("button", { name: "重试", exact: true }).click();
  await page.getByLabel("关闭图层").click();
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".atlas-photo img")].filter(
        (i) => i.naturalWidth,
      ).length === 5,
  );
  assert.equal(calls[1].force, true);
  assert.ok(calls[0].spaces.includes("ケ54"));
  const tile = (space) =>
    page
      .locator(".atlas-tile")
      .filter({ has: page.getByAltText("Test " + space, { exact: true }) });
  assert.equal(await tile("ケ54b").locator(".atlas-slot b").count(), 2);
  assert.equal(await tile("ケ54b").locator(".atlas-tags").count(), 0);
  assert.equal(await tile("ケ55ab").locator(".atlas-tags").innerText(), "AB");
  const clickSide = async (el) => {
    const box = await el.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  const dialog = page.locator("dialog[open]");
  const close = async () => {
    await dialog
      .getByRole("button", { name: "关闭", exact: true })
      .first()
      .click();
    await dialog.waitFor({ state: "hidden" });
  };
  for (const side of ["a", "b"]) {
    const area = tile("ケ54b").locator('[data-side="' + side + '"]');
    await clickSide(area);
    assert.match(await dialog.innerText(), new RegExp("Test ケ54" + side));
    const id = side === "a" ? "1" : "2";
    await dialog
      .locator('a[href="https://x.com/circle_' + side + '"]')
      .waitFor();
    await dialog
      .locator('a[href="https://pixiv.net/users/' + id + '"]')
      .waitFor();
    await dialog
      .locator('a[href="https://webcatalog.circle.ms/circle/' + id + '"]')
      .waitFor();
    await close();
  }
  for (const img of await tile("ケ55ab").locator("img").all()) {
    await clickSide(img);
    assert.match(await dialog.innerText(), /Test ケ55ab/);
    await close();
  }
  const lone = tile("ケ53b");
  assert.equal(await lone.locator('[data-side="a"] img').count(), 0);
  await clickSide(lone.locator('[data-side="a"]'));
  assert.equal(await dialog.count(), 0);
  assert.match(await page.locator(".cv-info").innerText(), /ケ53a/);
  await clickSide(lone.locator('[data-side="b"]'));
  assert.match(await dialog.innerText(), /Test ケ53b/);
  await close();
  await fillSearch(input, "ケ54b");
  await input.press("Enter");
  const info = await page.locator(".cv-info").innerText();
  assert.match(info, /Test ケ54b/);
  assert.doesNotMatch(info, /Test ケ54a/);
  await page.route("**/api/agent/webcatalog", (r) => r.abort());
  await page.reload();
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".atlas-photo img")].filter(
        (i) => i.naturalWidth,
      ).length === 5,
  );
  const toggleGenre = async () => {
    await page.getByRole("button", { name: "地图图层" }).click();
    await page.getByRole("checkbox", { name: "题材区域" }).click();
    await page.getByRole("button", { name: "关闭图层" }).click();
  };
  const canvas = page.locator(".atlas canvas").first();
  // Read the canvas itself so the legend alone cannot satisfy this check.
  const background = () =>
    canvas.evaluate(async (c) => {
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
      const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
      const pixels = [];
      for (let i = 0; i < data.length; i += 4 * 29) pixels.push(data[i]);
      return pixels;
    });
  const before = await background();
  await toggleGenre();
  await page.locator(".atlas-genre-key").waitFor();
  assert.match(
    await page.locator(".atlas-genre-key").innerText(),
    /ブルーアーカイブ/,
  );
  // Ignore subpixel differences along antialiased text and line edges.
  const changed = (pixels) =>
    pixels.filter((v, i) => Math.abs(v - before[i]) > 8).length / before.length;
  assert.ok(changed(await background()) > 0.25);
  await toggleGenre();
  assert.equal(await page.locator(".atlas-genre-key").count(), 0);
  assert.ok(changed(await background()) < 0.01);
  const x = async () => (await tile("ケ54b").boundingBox()).x;
  const origin = await x();
  await input.focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await x(), origin);
  await map.focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction((left) => {
    const img = document.querySelector(
      'img[alt="Test ケ54b"].atlas-photo, .atlas-photo img[alt="Test ケ54b"]',
    );
    return (
      img && img.closest(".atlas-tile").getBoundingClientRect().x < left - 40
    );
  }, origin);
  await page.keyboard.press("ArrowLeft");
  await page.getByRole("button", { name: "缩小", exact: true }).click();
  await page.getByRole("button", { name: "缩小", exact: true }).click();
  await page.locator(".atlas-photo img").first().waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 320, height: 760 });
  await hide.click();
  assert.equal(await page.locator("#map-list").isVisible(), false);
  await reveal.click();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.deepEqual(errors, []);
});
