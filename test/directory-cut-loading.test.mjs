import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";
import { available, plans } from "../src/layout.js";
import { mockCatalogExtension } from "./catalog-extension-fixture.mjs";

const pixel =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

// Check actual decoded grid images. A successful bridge reply alone does not
// guarantee that a cached blob reached a recycled card or finished decoding.
function loadedViewport() {
  const cards = [...document.querySelectorAll(".cg-booth[data-web-id]")].filter(
    (node) => {
      const rect = node.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < innerHeight;
    },
  );
  return (
    cards.length > 0 &&
    cards.every((card) => {
      const img = card.querySelector(".cg-images img");
      return (
        !card.dataset.cutState &&
        img?.naturalWidth === 1 &&
        !img.classList.contains("cg-loading")
      );
    })
  );
}

test("directory retries a cold miss, fetches ahead while scrolling and restores cached cuts", async (t) => {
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
  for (const bridge of ["extension", "mac"]) {
    await t.test(bridge, (t) => exercise(t, browser, assets, bridge));
  }
});

// Keep the Mac session queue and target serialization in the test. Only the
// final native message handler is replaced with the same intercepted fixture.
function mockMacSession(page) {
  return page.addInitScript(() => {
    window.cmcompNativeLinks = true;
    window.cmcompMacBridgeVersion = 2;
    async function postMessage({ input, cancel }) {
      if (cancel) return true;
      if (!input) return { status: "idle" };
      const response = await fetch("/api/agent/webcatalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      return response.json();
    }
    window.webkit = { messageHandlers: { cmcompSession: { postMessage } } };
  });
}

async function exercise(t, browser, assets, bridge) {
  const base = "http://127.0.0.1:4317";
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: "block",
    locale: "zh-CN",
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(() => page.close());
  if (bridge === "mac") await mockMacSession(page);
  else await mockCatalogExtension(page);

  // Supply enough distinct desks to push the first screen out of the virtual
  // window. Neither the initial list nor background watches provide any cuts.
  const rows = Object.values(plans)
    .flatMap((plan) => plan.tables)
    .filter((cell) => available(cell, 1))
    .slice(0, 3000)
    .map(({ code }, i) => ({
      webId: String(10000 + i),
      name: "Circle " + i,
      day: 1,
      space: code + "a",
      revision: "v1",
      favoriteColor: 0,
    }));
  const reads = [];
  const offsets = [];
  const pageSize = 100;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname === "/api/agent/webcatalog") {
      const {
        action,
        target,
        spaces,
        offset = 0,
      } = route.request().postDataJSON();
      if (action === "mapCuts" || action === "tiles") {
        const desks =
          action === "tiles" ? target.tileSpaces : (target?.spaces ?? spaces);
        const targets = rows.filter((b) =>
          desks.includes(b.space.slice(0, -1)),
        );
        const first = !reads.length;
        reads.push({
          ids: targets.map((b) => b.webId),
          y: await page.evaluate(() => scrollY),
          time: Date.now(),
        });
        // The first viewport is temporarily unavailable. On subsequent reads
        // simulate several scroll steps during one slow upstream response.
        if (!first) await delay(700);
        return route.fulfill({
          json: {
            status: "ready",
            rows: first
              ? []
              : targets.map((b) => ({
                  ...b,
                  images: [pixel],
                  ...(action === "tiles" ? { mapPreview: true } : {}),
                })),
          },
        });
      }
      if (action === "watch")
        return route.fulfill({ json: { status: "idle" } });
      if (action === "next") offsets.push(offset);
      const screen = rows.slice(offset, offset + pageSize);
      return route.fulfill({
        json: {
          status: "ready",
          url: "https://webcatalog.circle.ms/circle/list",
          atStart: offset === 0,
          rows: screen,
          visibleIds: screen.map((row) => row.webId),
          pageSize,
          more: offset + pageSize < rows.length,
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
  async function enterDirectory() {
    await page.locator("nav").waitFor();
    if (!(await page.locator(".directory").count()))
      await page
        .getByRole("button", { name: "社团列表", exact: true })
        .first()
        .click();
  }
  await page.goto(base);
  await enterDirectory();
  const first = page.locator('article[data-web-id="10000"]');
  await first.getByText("稍后重试", { exact: true }).waitFor();
  await page.waitForFunction(loadedViewport, null, { timeout: 6000 });
  const initialReads = () => reads.filter(({ ids }) => ids.includes("10000"));
  const [miss, retry] = initialReads();
  assert.ok(miss && retry, "missing first desk must retry without interaction");
  assert.ok(retry.time - miss.time >= 900 && retry.time - miss.time < 5000);
  const ahead = await page
    .locator(".cg-booth")
    .evaluateAll((cards) =>
      cards
        .filter((node) => node.getBoundingClientRect().top > innerHeight)
        .map((node) => node.dataset.webId),
    );
  assert.ok(ahead.length > 0);
  assert.ok(
    reads.some(({ ids }) => ids.some((id) => ahead.includes(id))),
    "at least one next-screen desk should already have been requested",
  );

  const beforeScroll = reads.length;
  // Use wheel input so the production scroll gate advances the directory;
  // a programmatic jump alone deliberately does not request the next page.
  for (let i = 0; i < 46; i++) {
    await page.mouse.wheel(0, 145);
    await delay(65);
  }
  const end = await page.evaluate(() => scrollY);
  const stop = Date.now();
  const scrolling = reads.slice(beforeScroll);
  assert.ok(
    scrolling.some(({ y }) => y > 0 && y < end),
    "continuous scrolling must not starve new image reads",
  );
  await first.waitFor({ state: "detached" });
  assert.deepEqual(offsets.slice(0, 2), [100, 200]);
  await page.waitForFunction(loadedViewport);
  t.diagnostic(
    `first batch ${miss.ids.length} desks, retry after ${retry.time - miss.time}ms, ${scrolling.length} reads during ${end}px scroll, viewport decoded ${Date.now() - stop}ms after stop`,
  );
  await page.evaluate(() => scrollTo(0, 0));
  await first.waitFor();
  await page.waitForFunction(loadedViewport);
  assert.equal(
    initialReads().length,
    2,
    "returning must not refetch the first cut",
  );
  // A page reload discards the in-memory object URLs and scheduler cooldowns.
  // The persisted cut must still be usable when the source only has metadata.
  await page.reload();
  await enterDirectory();
  await first.waitFor();
  await page.waitForFunction(loadedViewport);
  assert.equal(
    initialReads().length,
    2,
    "reload must reuse the persisted first cut",
  );
  assert.deepEqual(errors, []);
}
