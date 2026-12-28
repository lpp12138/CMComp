import assert from "node:assert/strict";
import test from "node:test";
import { build } from "vite";
import { available, plans } from "../src/layout.js";

const origin = "http://127.0.0.1:4317";
const url = "https://webcatalog.circle.ms/circle/list?day=1&view=web";
const pixel =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

// A cold restart has local rows and a reading anchor, but no live cursor.
// Mirror the native handler returning only IDs for unchanged cached batches.
async function seed({ url, pixel, spaces, paging }) {
  const booths = spaces.slice(0, 5100).map((space, i) => ({
    id: "b" + i,
    webId: String(i + 10000),
    name: "Circle " + (i + 1),
    day: 1,
    space,
    hall: "",
    thumbnailUrl: pixel,
    catalogRevision: "v1",
    marked: false,
    note: "",
  }));
  const order = {
    url,
    ids: booths.map((b) => b.webId),
    ends: Array.from({ length: 51 }, (_, i) => (i + 1) * 100),
    pageSize: 100,
  };
  localStorage["cmcomp.directory.paging"] = paging;
  localStorage["cmcomp.directoryOrders"] = JSON.stringify([order]);
  localStorage["cmcomp.directorySource"] = JSON.stringify({ url });
  localStorage["cmcomp.directory.positions"] = JSON.stringify([
    {
      key: JSON.stringify(["C109", "personal", "official", 1, "", []]),
      id: booths.at(-1).id,
      webId: booths.at(-1).webId,
      count: 40,
      offset: 0,
    },
  ]);
  await new Promise((resolve, reject) => {
    const req = indexedDB.open("cmcomp-personal", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("workspace");
      req.result.createObjectStore("images");
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("workspace", "readwrite");
      tx.objectStore("workspace").put(
        { event: "C109", maps: {}, items: [], booths },
        "C109",
      );
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => reject(tx.error);
    };
  });
}

function installReader({ url, pixel, spaces, warm }) {
  window.cmcompNativeLinks = true;
  window.cmcompDetailReader = true;
  window.offsets = [];
  window.pauseReader = Promise.withResolvers();
  async function postMessage({ input, slot }) {
    if (slot !== "list" || !input?.directory) return { status: "idle" };
    const { action, offset = 0 } = input;
    if (action === "next") {
      window.offsets.push(offset);
      if (offset === 2500) await window.pauseReader.promise;
    }
    const verified =
      warm &&
      action === "resume" &&
      input.directoryUrl === url &&
      input.resumeLimit === 5100 &&
      offset === 0;
    const screen = spaces.slice(offset, offset + 100).map((space, i) => ({
      webId: String(offset + i + 10000),
      name: "Circle " + (offset + i + 1),
      day: 1,
      space,
      images: [pixel],
      revision: "v1",
    }));
    return {
      url,
      status: "ready",
      ...(verified
        ? {
            verifiedIds: spaces.slice(0, 5100).map((_, i) => String(i + 10000)),
            verifiedMore: true,
          }
        : {}),
      visibleIds: screen.map((b) => b.webId),
      rows: offset === 5100 && action === "next" ? screen : [],
      atStart: offset === 0,
      more: offset + 100 < spaces.length,
      pageSize: 100,
    };
  }
  window.webkit = { messageHandlers: { cmcompSession: { postMessage } } };
}

test("one Next after restoring 5100 cached circles reaches 5200 and preserves detail navigation", async (t) => {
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
  for (const warm of [false, true]) {
    const reader = warm ? "verified cached prefix" : "restart at first page";
    for (const paging of ["manual", "auto"]) {
      await t.test(reader + " / " + paging, (t) =>
        exercise(t, browser, assets, warm, paging),
      );
    }
  }
});

async function exercise(t, browser, assets, warm, paging) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: "block",
    locale: "zh-CN",
  });
  t.after(() => page.close());
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const address = new URL(route.request().url());
    if (address.origin !== origin) return route.abort();
    if (address.pathname === "/seed")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html>",
      });
    if (address.pathname.startsWith("/api/"))
      return route.fulfill({ json: {} });
    const file = assets.get(
      address.pathname === "/" ? "/index.html" : address.pathname,
    );
    if (!file) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: file.code || file.source,
      contentType: file.fileName.endsWith(".js")
        ? "text/javascript"
        : "text/" + file.fileName.split(".").pop(),
    });
  });
  const spaces = Object.values(plans)
    .flatMap((plan) => plan.tables)
    .filter((cell) => available(cell, 1))
    .slice(0, 5300)
    .map((cell) => cell.code + "a");
  assert.equal(spaces.length, 5300);
  await page.goto(origin + "/seed");
  await page.evaluate(seed, { url, pixel, spaces, paging });
  await page.addInitScript(installReader, { url, pixel, spaces, warm });
  await page.goto(origin + "/?event=C109");
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .click();
  const next = page.locator(".wc-end button");
  const last = page.locator('[data-web-id="15099"] .cg-open');
  await last.waitFor();
  await page.waitForFunction((verified) => {
    const frame = JSON.parse(sessionStorage.getItem("cmcomp.lastScreen"));
    return (
      frame?.through === 5100 && frame.ids.length === (verified ? 5100 : 100)
    );
  }, warm);
  assert.deepEqual(await page.evaluate(() => window.offsets), []);
  // A single real wheel tick, with over a screen left before the tail,
  // must request exactly one unseen batch only in automatic mode.
  const y = await page.evaluate(() => {
    scrollTo(0, document.documentElement.scrollHeight - innerHeight * 2.75);
    return scrollY;
  });
  await page.mouse.move(640, 560);
  await page.mouse.wheel(0, 100);
  await page.waitForFunction((y) => scrollY > y, y);
  if (paging === "manual") {
    assert.deepEqual(await page.evaluate(() => window.offsets), []);
    await next.click();
  }
  const progress = page.locator('.wc-end [role="progressbar"]');
  if (!warm) {
    await page.waitForFunction(() => window.offsets.includes(2500));
    assert.equal(await next.isDisabled(), true);
    assert.equal(
      await page.evaluate(
        () => JSON.parse(sessionStorage["cmcomp.lastScreen"]).through,
      ),
      5100,
    );
    assert.equal(await progress.getAttribute("aria-valuenow"), "25");
    assert.equal(await progress.getAttribute("aria-valuemax"), "51");
    assert.match(await progress.innerText(), /正在恢复官网目录 25 \/ 51/);
    await page.evaluate(() => window.pauseReader.resolve());
  }
  await page.waitForFunction(() => window.offsets.includes(5100));
  await page.locator(".wc-end button:enabled").waitFor();
  assert.equal(await progress.count(), 0);
  const offsets = await page.evaluate(() => window.offsets);
  assert.deepEqual(
    offsets,
    warm ? [5100] : Array.from({ length: 51 }, (_, i) => 100 * (i + 1)),
  );
  await page.waitForFunction(
    () =>
      JSON.parse(localStorage["cmcomp.directoryOrders"])[0].ids.length === 5200,
  );
  const ids = await page.evaluate(
    () => JSON.parse(localStorage["cmcomp.directoryOrders"])[0].ids,
  );
  assert.deepEqual(
    ids,
    Array.from({ length: 5200 }, (_, i) => String(i + 10000)),
  );
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const target = page.locator('[data-web-id="15199"] .cg-open');
  await target.click();
  await page
    .locator("dialog[open]")
    .getByText("Circle 5200", { exact: true })
    .first()
    .waitFor();
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").waitFor({ state: "hidden" });
  await target.waitFor();
  assert.deepEqual(await page.evaluate(() => window.offsets), offsets);
  assert.deepEqual(errors, []);
}
