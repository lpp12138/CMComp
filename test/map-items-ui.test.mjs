import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { createServer } from "vite";
import { searchMapByTouch } from "./search-input.mjs";
import { desks } from "../src/venueData.js";
import { atlasKey } from "../src/mapScene.js";

test("map checklist edits the tapped booth and keeps partial purchases on mobile", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const server = await createServer({
    mode: "pages",
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  t.after(() => server.close());
  const origin = server.resolvedUrls.local[0];
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    deviceScaleFactor: 2,
    isMobile: true,
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(10000);
  await page.route("**/*", (route) =>
    route.request().url().startsWith(origin) ? route.continue() : route.abort(),
  );
  await page.goto(origin + "?event=C109");
  const info = page.locator(".cv-info");
  const dialog = page.locator("dialog[open]");
  const save = async () => {
    await dialog.locator('button.primary[type="submit"]').tap();
    await dialog.waitFor({ state: "hidden" });
  };
  for (const side of ["a", "b"]) {
    await searchMapByTouch(page, "ケ54" + side);
    await info.locator(":scope > button.primary").tap();
    await dialog.locator('input[name="name"]').fill("Circle " + side);
    await save();
  }

  // The last selected booth is B. Adding from A must not inherit that selection.
  await searchMapByTouch(page, "ケ54");
  const a = info.getByRole("group", { name: "Circle a", exact: true });
  const b = info.getByRole("group", { name: "Circle b", exact: true });
  await a.locator("[data-add-item]").tap();
  await dialog.locator('[name="name"]').fill("New book");
  await dialog.locator('[name="price"]').fill("500");
  await save();
  await a.getByText("New book").waitFor();
  assert.equal(await b.locator(".item").count(), 0);
  await a.locator("[data-edit-item]").tap();
  await dialog.locator('[name="quantity"]').fill("3");
  await dialog.locator('[name="purchased"]').fill("1");
  await save();
  await a.getByText(/待购 2 件 · ¥1,000/).waitFor();
  assert.ok(await info.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await a.locator('.line-check[aria-pressed="mixed"]').tap();
  await a.locator('.line-check[aria-pressed="true"]').tap();
  await a.locator('.line-check[aria-pressed="mixed"]').waitFor();
  await b.locator("[data-add-item]").tap();
  await dialog.locator('[name="name"]').fill("Badge");
  await save();
  await b.getByText("Badge").waitFor();
  await a.locator(".inline-note .flat").tap();
  const note = a.locator(".inline-note textarea");
  await note.fill("Check the first edition");
  await note.press("Control+Enter");
  await a
    .locator(".inline-note .flat")
    .getByText("Check the first edition")
    .waitFor();
  await page.reload();
  await searchMapByTouch(page, "ケ54");
  await a.getByText(/待购 2 件 · ¥1,000/).waitFor();
  await b.getByText("Badge").waitFor();
  assert.equal(await a.locator(".item").count(), 1);
  assert.match(await a.locator(".progress-badge").innerText(), /1\/3/);
  assert.match(await a.locator(".inline-note").innerText(), /first edition/);
  assert.doesNotMatch(
    await b.locator(".inline-note").innerText(),
    /first edition/,
  );
  assert.equal(await b.locator(".item").count(), 1);

  await info.locator(".close-desk").tap();
  const slot = page.locator('.atlas-slot[data-side="a"]').first();
  await slot.scrollIntoViewIfNeeded();
  const box = await slot.boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await a.getByText("New book").waitFor();
  assert.equal(await b.count(), 0);
  assert.equal(await dialog.count(), 0);
  await a.locator(":scope > button").first().tap();
  await dialog.getByText("New book").waitFor();
  await dialog.locator(".dialogtitle button").tap();
  await dialog.waitFor({ state: "hidden" });

  await page.locator(".walk-filter-toggle").tap();
  const filters = page.locator(".walk-filters");
  await filters.getByRole("button", { name: "待购", exact: true }).tap();
  await filters.getByRole("button", { name: "查看地图" }).tap();
  await searchMapByTouch(page, "ケ54a");
  const pending = page
    .locator("#map-list .entry")
    .filter({ hasText: "Circle a" });
  await pending.waitFor();
  await a.locator('.line-check[aria-pressed="mixed"]').tap();
  // A leaves the pending list but its open card must still offer undo.
  await pending.waitFor({ state: "detached" });
  await a.locator('.line-check[aria-pressed="true"]').tap();
  await a.getByText(/待购 2 件 · ¥1,000/).waitFor();
  await pending.waitFor();
  await info.locator(".walk-shortcut button").tap();
  await b.getByText("Badge").waitFor();
  assert.equal(await a.count(), 0);
  await b.locator("[data-add-item]").tap({ trial: true });
  await b.locator('.line-check[aria-pressed="false"]').tap();
  await b.locator('.line-check[aria-pressed="true"]').waitFor();
  await info.locator(".close-desk").tap();
  await searchMapByTouch(page, "ケ54b");
  await info.getByText(/清除筛选/).waitFor();
  assert.equal(await info.getByText("添加摊位").count(), 0);
  await info.getByText(/清除筛选/).tap();
  await b.locator('.line-check[aria-pressed="true"]').waitFor();
  assert.equal(await a.count(), 0);

  // The physical booth fades independently of the purchase label layer.
  // Its check remains opaque, and the unfinished neighbour stays unchanged.
  await info.locator(".close-desk").tap();
  await page.evaluate(([key, { x, y, floor }]) => {
    localStorage[key] = JSON.stringify({ x, y, floor, k: 64 });
  }, [atlasKey("C109", 1, false), desks.get("ケ54")]);
  await page.reload();
  await page.locator(".cv-expand").tap();
  const complete = page.locator('.atlas-slot[data-side="b"][data-bought]');
  await complete.waitFor();
  const opacity = (node) => node.evaluate((el) => +getComputedStyle(el).opacity);
  assert.ok(await opacity(complete.locator(":scope > div")) < 0.6);
  assert.equal(await opacity(complete.locator('[data-progress="bought"]')), 1);
  assert.equal(await opacity(slot.locator(":scope > div")), 1);
  assert.match(await complete.evaluate((el) => getComputedStyle(el).backgroundColor), /^rgba/);

  // At this scale the two halves are too small to tap directly. The
  // purchase labels must still lead to their own checklist.
  await page.addInitScript(
    ([key, { x, y, floor }]) => {
      localStorage[key] = JSON.stringify({ x, y, floor, k: 1.5 });
      localStorage["cmcomp.layers.v2"] = JSON.stringify({
        preset: "custom",
        layers: { purchases: true },
      });
    },
    [atlasKey("C109", 1, false), desks.get("ケ54")],
  );
  await page.reload();
  await page.locator(".cv-expand").tap();
  const expanded = page.locator(".map-shell.expanded");
  const label = (side) =>
    expanded.getByRole("button", {
      name: "购买列表 · ケ54" + side,
      exact: true,
    });
  await label("b").tap();
  await b.getByText("Badge").waitFor();
  assert.equal(await a.count(), 0);
  await b.locator('.line-check[aria-pressed="true"]').tap();
  await b.locator('.line-check[aria-pressed="false"]').waitFor();
  await info.locator(".close-desk").tap();
  await label("a").tap();
  await a.getByText(/待购 2 件 · ¥1,000/).waitFor();
  assert.equal(await b.count(), 0);
  assert.equal(await expanded.locator(".atlas-slot").count(), 0);
  await a.locator("[data-edit-item]").tap();
  assert.equal(await dialog.locator('[name="name"]').inputValue(), "New book");
  await save();
  await expanded.locator(".cv-info .close-desk").tap();

  // Closing the sheet resizes the viewport and recalculates card positions.
  await label("a").tap({ trial: true });
  const card = await label("a").boundingBox();
  const x = card.x + card.width / 2,
    y = card.y + card.height / 2;
  const client = await page.context().newCDPSession(page);
  // Model a deliberate pan with a stationary release. A synthetic fling can
  // consume the next tap to stop momentum before the layers button sees it.
  const start = Date.now() / 1000 - 0.35;
  const touch = (type, elapsed, ...touchPoints) =>
    client.send("Input.dispatchTouchEvent", { type, timestamp: start + elapsed, touchPoints });
  await touch("touchStart", 0, { x, y });
  await touch("touchMove", 0.15, { x: x + 35, y });
  await touch("touchEnd", 0.35);
  await label("a").waitFor();
  assert.equal(await info.count(), 0);
  assert.equal(await dialog.count(), 0);
  const layers = expanded.getByRole("button", { name: "地图图层" });
  await layers.tap();
  assert.equal(await layers.getAttribute("aria-expanded"), "true");
  await expanded.getByRole("checkbox", { name: "购买内容" }).uncheck();
  await expanded.locator(".atlas-header button").tap();
  assert.equal(await expanded.locator(".atlas-purchase").count(), 0);
});
