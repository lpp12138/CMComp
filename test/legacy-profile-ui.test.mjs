import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { createServer } from "vite";
import { searchMapByTouch } from "./search-input.mjs";

test("legacy favorite can refresh links and replace a stale thumbnail on mobile", t => exercise(t, false));
test("release-26 Mac loads both links and updated artwork through its existing work bridge", t => exercise(t, true));

async function exercise(t, sharedWork) {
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
  await page.addInitScript(sharedWork => {
    if (sharedWork) {
      window.cmcompDetailReader = true;
      window.cmcompReleaseTag = "release-26";
    }
    window.cmcompNativeLinks = true;
    localStorage.setItem("cmcomp.socialLookup", '{"auto":false}');
    window.webkit = {
      messageHandlers: {
        cmcompSession: {
          async postMessage({ input, slot }) {
            if (sharedWork && input && !["list", "work", "companies", "chat", "x", "profile", "post"].includes(slot))
              throw Error("无效的网页请求");
            const target = input?.target;
            const artwork = sharedWork
              ? slot === "work" && input.action === "mapCuts" && target.spaces.length === 1 &&
                target.spaces[0] === "ケ54" && !target.visibleCuts && !target.lookup && !target.profileId
              : slot === "artwork";
            if (target?.visibleCuts && target.day === 2 && target.spaces.includes("A01")) {
              const art = document.createElement("canvas");
              window.gapAt = performance.now();
              art.width = 125;
              return { status: "ready", rows: [{
                name: "Offscreen", day: 2, space: "A01a", webId: "34003",
                images: [art.toDataURL()],
              }] };
            }
            if ((target?.visibleCuts || artwork) && target.spaces.includes("ケ55")) {
              const art = document.createElement("canvas");
              const pass = artwork
                ? (window.cutReads = (window.cutReads || 0) + 1)
                : 0;
              if (pass > 1) {
                await new Promise((resolve) => {
                  window.finishCut = resolve;
                });
                delete window.finishCut;
              }
              art.width = pass <= 1 ? 180 : 240;
              art.height = 256;
              return {
                status: "ready",
                rows: [
                  {
                    webId: "34002",
                    name: "Rebuilt",
                    day: 1,
                    space: "ケ55a",
                    images: [
                      pass === 3
                        ? "data:image/png;base64,YQ=="
                        : art.toDataURL(),
                    ],
                  },
                ],
              };
            }
            if (!artwork && !target?.lookup && !target?.profileId)
              return { status: "idle" };
            const row = {
              name: "Legacy",
              day: 1,
              space: "ケ54a",
              webId: "34001",
            };
            if (artwork) {
              await new Promise(resolve => { window.releaseOld = resolve; });
              const art = document.createElement("canvas");
              art.width = 180;
              art.height = 256;
              row.images = [art.toDataURL()];
            } else row.socialUrls = ["https://x.com/legacy"];
            return { status: "ready", rows: [row] };
          },
        },
      },
    };
  }, sharedWork);
  await page.goto(origin + "?event=C109");
  await page.evaluate(async () => {
    const { personalApi } = await import("./src/personal.js");
    const row = {
      name: "Legacy",
      day: 1,
      space: "ケ54",
      marked: true,
      sourceId: "C109:42",
      rawRow: ["Circle", "42"],
      color: 1,
    };
    await personalApi("favorites", "POST", { rows: [row] });
    const art = document.createElement("canvas");
    art.width = 56;
    art.height = 80;
    await personalApi("cuts", "POST", {
      format: "cmcomp-cuts-C109",
      rows: [{ ...row, images: [art.toDataURL()] }],
    });
  });
  await page.reload();
  await page.getByText(/仅保存在本机.*1 个摊位/).waitFor();
  await searchMapByTouch(page, "ケ54");
  await page
    .locator(".cv-info .cv-circle")
    .filter({ hasText: "Legacy" })
    .locator(":scope > button")
    .first()
    .tap();
  const sheet = page.locator("dialog[open].booth-sheet");
  await page.waitForFunction(
    () => document.querySelector(".detail img")?.naturalWidth === 56,
  );
  await page.waitForFunction(() => !!window.releaseOld);
  await sheet.getByRole("button", { name: "刷新链接" }).tap();
  // The old bridge uses work for both an unbound desk lookup and art.
  if (sharedWork) await page.evaluate(() => window.releaseOld());
  await sheet.locator('.mr-links a[href="https://x.com/legacy"]').waitFor();
  if (!sharedWork) {
    assert.equal(await page.locator(".detail img").evaluate(img => img.naturalWidth), 56);
    await page.evaluate(() => window.releaseOld());
  }
  await page.waitForFunction(
    () => document.querySelector(".detail img")?.naturalWidth === 180,
  );
  const saved = await page.evaluate(async () => {
    const { personalApi } = await import("./src/personal.js");
    return (await personalApi("team")).booths.map((b) => [
      b.webId,
      b.space,
      b.marked,
    ]);
  });
  assert.deepEqual(saved, [["34001", "ケ54a", true]]);
  if (sharedWork) return;
  // A freshly synchronized favorite has a verified ID but no cut yet.
  await page.evaluate(async () => {
    const { personalApi } = await import("./src/personal.js");
    await personalApi("favorites", "POST", {
      rows: [
        {
          name: "Rebuilt",
          day: 1,
          space: "ケ55a",
          marked: true,
          sourceId: "C109:43",
          webId: "34002",
          color: 1,
        },
      ],
    });
  });
  await page.reload();
  await page.getByText(/仅保存在本机.*2 个摊位/).waitFor();
  await page.waitForFunction(
    () => document.querySelector('#map-list img[alt="Rebuilt"]')?.naturalWidth === 180,
    null, { timeout: 2800 },
  );
  await searchMapByTouch(page, "ケ55");
  await page
    .locator(".cv-info .cv-circle")
    .filter({ hasText: "Rebuilt" })
    .locator(":scope > button")
    .first()
    .tap();
  await page.waitForFunction(
    () => document.querySelector(".detail img")?.naturalWidth === 180,
  );

  await page.waitForFunction(() => window.cutReads === 1);
  const openAgain = async () => {
    await sheet.locator(".dialogtitle button").tap();
    await sheet.waitFor({ state: "hidden" });
    await page
      .locator(".cv-info .cv-circle")
      .filter({ hasText: "Rebuilt" })
      .locator(":scope > button")
      .first()
      .tap();
    await page.waitForFunction(() => !!window.finishCut);
  };
  const width = () =>
    sheet.locator(".detail img").evaluate(async (img) => {
      await img.decode();
      return img.naturalWidth;
    });
  await openAgain();
  assert.equal(await width(), 180);
  await sheet.locator(".detail .art").tap();
  await page.waitForFunction(() => document.querySelector(".mr-zoom img")?.naturalWidth === 180);
  await page.evaluate(() => window.finishCut());
  await page.waitForFunction(
    () => document.querySelector(".detail img")?.naturalWidth === 240,
  );
  await page.waitForFunction(() => document.querySelector(".mr-zoom img")?.naturalWidth === 240);
  await page.locator(".mr-zoom-bar button").last().tap();
  await openAgain();
  assert.equal(await width(), 240);
  await page.evaluate(() => window.finishCut());
  await page.waitForFunction(() => !window.finishCut);
  assert.equal(await width(), 240);
  assert.equal(await page.evaluate(() => window.cutReads), 3);
  await sheet.getByRole("button", { name: /社团头图.*重试/ }).waitFor();
  // Let recovery find a legacy favorite on another day without scrolling.
  await page.evaluate(async () => {
    const { personalApi } = await import("./src/personal.js");
    await personalApi("favorites", "POST", { rows: [{
      name: "Offscreen", day: 2, space: "A01a", marked: true,
      sourceId: "C109:44", color: 1,
    }] });
  });
  await page.reload();
  await page.getByText(/仅保存在本机.*3 个摊位/).waitFor();
  await page.waitForFunction(() => window.gapAt >= 2900);
  const savedGap = await page.waitForFunction(async () => {
    const { personalApi } = await import("./src/personal.js");
    const saved = (await personalApi("team")).booths.find(b => b.sourceId === "C109:44");
    return saved?.marked && saved.webId === "34003" && !!saved.thumbnailUrl;
  }, null, { polling: 300 });
  assert.equal(await savedGap.jsonValue(), true);
  assert.equal(await page.locator('#map-list img[alt="Offscreen"]').count(), 0);
}
