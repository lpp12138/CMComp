import assert from "node:assert/strict";
import test from "node:test";
import { build } from "vite";
import { mockCatalogExtension } from "./catalog-extension-fixture.mjs";

// Exercise the real directory, its IndexedDB cache and its favorite queue.
// All official reads, image requests and writes end at intercepted fixtures.
test("3,000 mixed official cards keep a bounded DOM, actions and reading position", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium)
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, headless: true });
        break;
      } catch {}
    }
  if (!browser) return t.skip("Install Chromium first");
  t.after(() => browser.close());
  const { output } = await build({
    logLevel: "error",
    envFile: false,
    build: { write: false },
  });
  const assets = new Map(output.map((file) => ["/" + file.fileName, file]));
  const base = "http://127.0.0.1:4317";
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: "block",
    locale: "zh-CN",
  });
  const reads = [],
    errors = [],
    writes = [];
  let resumes = 0;
  page.setDefaultTimeout(10000);
  page.on("pageerror", (error) => errors.push(error.message));
  await mockCatalogExtension(page);
  const rows = Array.from({ length: 3000 }, (_, i) => ({
    webId: String(10000 + i),
    name: "Circle " + i,
    day: i < 2400 ? 1 : 2,
    space: "ア" + (1 + (i % 90)) + (i % 7 ? "a" : "ab"),
    revision: "v1",
    favoriteColor: 0,
    ...(i % 11 ? {} : { pr: ["https://example.org/promo.png"] }),
  }));
  const pageSize = 600;
  let day = 0;
  let waking = false;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname === "/api/agent/webcatalog") {
      const body = route.request().postDataJSON();
      if (body.action === "resume") resumes++;
      if (body.action === "next") reads.push(body.offset);
      if (body.action === "favorite") {
        const { webId, name, marked } = body;
        writes.push({ webId, name, marked });
        const color = marked ? 1 : 0;
        rows[Number(webId) - 10000].favoriteColor = color;
        return route.fulfill({
          json: { webId, marked, color, circleNote: "" },
        });
      }
      const restarted = waking && body.action === "watch";
      if (restarted) waking = false;
      if ((!restarted && body.action === "watch") || body.action === "mapCuts")
        return route.fulfill({ json: { status: "idle" } });
      if (body.action === "search") day = body.day || 0;
      const all = day ? rows.filter((row) => row.day === day) : rows;
      const offset = body.action === "next" ? body.offset : 0;
      const screen = all.slice(offset, offset + pageSize);
      return route.fulfill({
        json: {
          status: "ready",
          url:
            "https://webcatalog.circle.ms/circle/list" +
            (day ? "?day=" + day : ""),
          atStart: offset === 0,
          restarted,
          rows: screen,
          visibleIds: screen.map((row) => row.webId),
          pageSize,
          more: offset + pageSize < all.length,
        },
      });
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

  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const leave = async () => {
    await page
      .locator("nav button")
      .filter({ hasText: "购买清单" })
      .first()
      .click();
    await page.locator(".directory").waitFor({ state: "detached" });
  };
  const count = (n) =>
    page
      .locator(".dir-summary strong")
      .filter({ hasText: String(n) })
      .waitFor();
  const enter = async () => {
    await page.locator("nav").waitFor();
    if (!(await page.locator(".directory").count())) {
      await button("社团列表").click();
    }
    await page.locator(".dir-summary strong").waitFor();
  };
  const card = (webId) => page.locator('article[data-web-id="' + webId + '"]');
  const settle = () =>
    page.evaluate(async () => {
      for (let n = 0; n < 4; n++) await new Promise(requestAnimationFrame);
    });
  const visible = () =>
    page.evaluate(() => {
      const header = document.querySelector(".directory-header");
      const inset =
        header && getComputedStyle(header).position === "sticky"
          ? header.getBoundingClientRect().bottom
          : 0;
      const cards = [...document.querySelectorAll("article[data-web-id]")];
      const inView = cards.filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.bottom > inset && rect.top < innerHeight;
      });
      return {
        first: inView[0]?.dataset.webId,
        y: inView[0]?.getBoundingClientRect().top - inset,
        center: inView[Math.floor(inView.length / 2)]?.dataset.webId,
        size: cards.length,
        ids: inView.map((card) => Number(card.dataset.webId)),
      };
    });
  await page.goto(base);
  await enter();
  await count(pageSize);
  for (let end = 2 * pageSize; end <= rows.length; end += pageSize) {
    await page.locator(".wc-end button").click();
    await count(end);
    await settle();
    assert.ok((await visible()).size < 400);
  }
  await page.locator(".cg-double").first().waitFor();
  await page.locator(".cg-pr").first().waitFor();
  for (const ratio of [0.25, 0.55, 1, 0.67]) {
    await page.evaluate(
      (ratio) => scrollTo(0, document.documentElement.scrollHeight * ratio),
      ratio,
    );
    await settle();
    const view = await visible();
    assert.ok(view.first && view.size < 400, JSON.stringify(view));
    assert.ok(
      Math.abs(Number(view.first) - 10000 - ratio * rows.length) < 75,
      JSON.stringify(view),
    );
    assert.deepEqual(
      view.ids,
      view.ids.map((_, i) => Number(view.first) + i),
    );
    if (ratio === 1) await card("12999").waitFor();
  }
  const id = (await visible()).center;
  // After a native idle eviction a watch can return a fresh first batch.
  // It must not be spliced into the middle of the local reading order.
  const beforeWake = await visible();
  const readCount = reads.length;
  const firstBatch = page.waitForResponse(
    async (response) =>
      response.url() === base + "/api/agent/webcatalog" &&
      response.request().postDataJSON().action === "watch" &&
      (await response.json()).restarted === true,
  );
  waking = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await firstBatch;
  await settle();
  await count(rows.length);
  assert.equal((await visible()).center, beforeWake.center);
  assert.equal(reads.length, readCount);
  const { name } = rows[Number(id) - 10000];
  await card(id).locator(".cg-open").click();
  await page
    .locator("dialog[open] .detail")
    .filter({ hasText: name })
    .waitFor();
  // Previous/next in the detail dialog uses the live directory cursor.
  // Closing the dialog must not trigger another first-page read.
  const beforeClose = resumes;
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").waitFor({ state: "detached" });
  await card(id).locator(".cg-mark button").first().click();
  await card(id).locator('[aria-pressed="true"][aria-busy="false"]').waitFor();
  assert.deepEqual(writes, [{ webId: id, name, marked: true }]);
  await settle();
  assert.equal(resumes, beforeClose);
  assert.equal((await visible()).center, id);
  // Keep a partial row, away from a rounding boundary during the viewport change.
  const { y } = await visible();
  await page.evaluate((delta) => scrollBy(0, delta), y + 35);
  await settle();
  const anchor = await visible();
  const checkRestored = async () => {
    await card(anchor.first).waitFor();
    await settle();
    const actual = await visible();
    assert.equal(actual.first, anchor.first);
    assert.ok(
      Math.abs(actual.y - anchor.y) <= 1,
      JSON.stringify({ actual, anchor }),
    );
    assert.ok(actual.size < 400);
  };
  await leave();
  const resumed = page.waitForResponse(
    (response) =>
      response.url() === base + "/api/agent/webcatalog" &&
      response.request().postDataJSON().action === "resume",
  );
  await enter();
  await resumed;
  await checkRestored();
  await page.reload();
  await enter();
  await checkRestored();
  await card(id).locator('[aria-pressed="true"]').waitFor();
  const date = async (text) => {
    const control = page.locator(".days button").filter({ hasText: text });
    // The browser can move the page before delivering the click. Let the
    // scroll event run to ensure this transient jump does not erase progress.
    await control.scrollIntoViewIfNeeded();
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await control.click();
  };
  await date("Day 2");
  await count(600);
  await date("全部");
  await checkRestored();
  await leave();
  await page.setViewportSize({ width: 390, height: 844 });
  await enter();
  await card(anchor.first).waitFor();
  await settle();
  const rect = await card(anchor.first).boundingBox();
  assert.ok(
    rect && rect.y + rect.height > 0 && rect.y < 844,
    JSON.stringify(rect),
  );
  // Explicit bookmarks are independent of automatic per-filter progress.
  const prompts = [];
  page.on("dialog", async (d) => {
    prompts.push(d.type());
    await d.dismiss();
  });
  const add = page.getByRole("button", { name: "添加书签", exact: true });
  const jump = page.locator(".db-tools button").last();
  await page.evaluate(() =>
    scrollTo(0, document.documentElement.scrollHeight * 0.46),
  );
  await settle();
  const arrow = page.locator(".db-arrow");
  const xy = await arrow.boundingBox();
  assert.ok(xy && xy.x < 45);
  await page.mouse.move(xy.x + 16, xy.y + 18);
  await page.mouse.down();
  await page.mouse.move(xy.x + 16, 480, { steps: 8 });
  await page.locator(".db-guide").waitFor();
  const rowTop = (await page.locator(".db-guide").boundingBox()).y;
  const marked = await page.evaluate(
    (top) =>
      [...document.querySelectorAll("article[data-web-id]")].find(
        (c) => Math.abs(c.getBoundingClientRect().top - top) < 2,
      )?.dataset.webId,
    rowTop,
  );
  assert.ok(marked);
  await page.mouse.up();
  await add.click();
  await jump.click();
  assert.equal(await page.locator(".db-jump").count(), 1);
  const firstLabel = await page.locator(".db-jump").innerText();
  assert.match(firstLabel, /第 \d+ 行/);
  assert.doesNotMatch(firstLabel, /Circle|ア/);
  await page.keyboard.press("Escape");
  await date("Day 2");
  await count(600);
  await page.reload();
  await enter();
  await count(600);
  await jump.click();
  assert.equal(await page.locator(".db-jump").count(),0);
  await jump.click();
  await add.click();
  await jump.click();
  assert.match(await page.locator(".db-jump").innerText(), /Day 2/);
  await jump.click();
  await date("全部");
  await card(marked).waitFor();
  await settle();
  const back = page.locator(".db-tools .db-return");
  await page.evaluate(() => scrollTo(0, 12471));
  await settle();
  const origin = await visible();
  await jump.click();
  await page.locator(".db-jump").click();
  await card(marked).waitFor();
  await settle();
  assert.equal(await page.locator(".db-panel, dialog[open]").count(), 0);
  const landed = await card(marked).boundingBox();
  assert.ok(landed && landed.y >= -1 && landed.y < 200, JSON.stringify(landed));
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await back.click();
  await back.waitFor({ state: "hidden" });
  await settle();
  const returned = await visible();
  assert.equal(returned.first, origin.first);
  assert.ok(
    Math.abs(returned.y - origin.y) <= 2,
    JSON.stringify({ origin, returned }),
  );
  await jump.click();
  await page.locator(".db-jump").click();
  await back.waitFor();
  await page.setViewportSize({ width: 1280, height: 800 });
  await settle();
  await jump.click();
  await settle();
  assert.notEqual(await page.locator(".db-jump").innerText(), firstLabel);
  await page.locator(".db-jump.db-return").click();
  await back.waitFor({ state: "hidden" });
  await settle();
  const restoredWide = await card(origin.first).boundingBox();
  assert.ok(
    restoredWide &&
      restoredWide.y < 200 &&
      restoredWide.y + restoredWide.height > 75,
    JSON.stringify(restoredWide),
  );
  await page.locator(".db-jump").click();
  await back.waitFor();
  await settle();
  const wide = await card(marked).boundingBox();
  assert.ok(wide && wide.y >= 0 && wide.y < 200, JSON.stringify(wide));
  assert.deepEqual(prompts, []);
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.equal(await page.locator(".db-panel").count(), 1);
  await page.locator(".db-title button").click();
  assert.equal(await page.locator(".db-panel").count(), 0);
  await jump.click();
  await page.locator(".db-row button").last().click();
  assert.equal(await page.locator(".db-jump").count(), 0);
  await page.keyboard.press("Escape");
  await date("Day 2");
  await count(600);
  await jump.click();
  assert.match(await page.locator(".db-jump").innerText(), /Day 2/);
  assert.equal(await back.count(),0);
  // Returning to an existing range must not re-request every page.
  assert.deepEqual(reads, [600, 1200, 1800, 2400]);
  assert.deepEqual(errors, []);
});
