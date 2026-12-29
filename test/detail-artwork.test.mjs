import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { reader } from "../scripts/mobile-reader.mjs";
import { upgradeMapCuts } from "../src/circleSync.js";

test("detail revalidates only the selected image at an unchanged URL, including rate limits", async t => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath())) return t.skip();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const origin = "https://webcatalog.circle.ms";
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.height = 256;
    canvas.width = 120;
    const stale = canvas.toDataURL().split(",")[1];
    canvas.width = 180;
    return { stale, fresh: canvas.toDataURL().split(",")[1] };
  });
  let limited = false;
  const requests = [];
  await page.route("**/*", route => {
    const req = route.request();
    if (req.resourceType() === "document") return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta charset="utf-8"><title>C109</title>' +
        ["a","b"].map((side, i) => '<div data-webcatalog-wcid="' + (531+i) + '">' +
          '<div class="circle-placement">1日目(火)東1ケ54' + side + '</div>' +
          '<div class="circle-name">Example</div><img class="native-cut-image" src="/Spa/CachedImage/' + side + '"></div>').join(""),
    });
    if (req.resourceType() === "fetch") {
      requests.push(req.url());
      if (limited) return route.fulfill({ status: 429, headers: { "Retry-After": "26" } });
    }
    return route.fulfill({ contentType: "image/png", body: Buffer.from(req.resourceType() === "fetch" ? png.fresh : png.stale, "base64") });
  });
  const booth = { day: 1, space: "ケ54b", webId: "532", name: "Example" };
  const request = async (_, input) => {
    const target = reader.mapRequest(input);
    assert.equal(target.cutId, "532");
    await page.goto(target.url);
    await page.addScriptTag({ content: reader.script + "\nwindow.runRead = read;" });
    return page.evaluate(target => window.runRead({ action: "mapCuts", target }), target);
  };
  let written;
  await upgradeMapCuts({
    day: 1, upgrades: [{ ...booth, code: "ケ54" }], detail: { booth, isLocal: true },
    request, checkImage: async image => !!image,
    api: async (_, __, data) => { written = data.rows; return { matched: 1 }; },
  });
  assert.deepEqual(requests, [origin + "/Spa/CachedImage/b"]);
  assert.equal(written.length, 1);
  assert.equal(written[0].webId, "532");
  assert.match(written[0].images[0], /^data:image\/jpeg;/);
  assert.equal(await page.evaluate(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return image.naturalWidth;
  }, written[0].images[0]), 180);
  limited = true;
  const result = await request(null, { action: "mapCuts", spaces: ["ケ54"], day: 1, cutId: "532" });
  assert.equal(result.status, "limited");
  assert.equal(result.retryAfter, "26");
});
