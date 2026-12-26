import test from "node:test";
import assert from "node:assert/strict";
import { readCompanies } from "../agent/companyReader.mjs";

const origin = "https://webcatalog.circle.ms";
test("serialized booth reader waits for rendered cards, handles one scroll and never fetches images itself", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium) return t.skip("playwright-core unavailable");
  const browser = await chromium
    .launch({ headless: true })
    .catch(() =>
      chromium.launch({ channel: "chrome", headless: true }).catch(() => null),
    );
  if (!browser) return t.skip("Chrome / Chromium unavailable");
  t.after(() => browser.close());
  const page = await browser.newPage();
  const requests = [];
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path === "/booth/list")
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><meta charset="utf-8">
      <style>main{overflow:auto;height:200px}article{height:200px}img{width:100px;height:60px}</style>
      <main class="booth-grid"></main>`,
      });
    if (path === "/Spa/BoothImage/21/5/1234")
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60"><rect width="100" height="60" fill="blue"/></svg>',
      });
    return route.abort();
  });
  await page.goto(origin + "/booth/list");
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("BoothBaseDatabase240");
      req.onupgradeneeded = () =>
        req.result.createObjectStore("boothBase", {
          keyPath: ["acceptLanguage", "lastModified"],
        });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction("boothBase", "readwrite");
    tx.objectStore("boothBase").put({
      acceptLanguage: "ja",
      lastModified: 7,
      boothInfo: {
        areas: [{ area: "c1", name: "企業ブース" }],
        booths: [
          {
            boothId: 21,
            displayNumber: 4321,
            area: "c1",
            geo: { spaces: [[2, 65, 4, 67]] },
          },
          {
            boothId: 22,
            displayNumber: "０８０",
            area: "c1",
            geo: { cut: [3, 19, 5, 20] },
          },
          { boothId: 23, displayNumber: 901, area: "c1" },
        ],
      },
    });
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
    setTimeout(() => {
      document.querySelector("main").innerHTML = `
      <article class="booth-cell"><div><img alt="サンプルＡ" src="/Spa/BoothImage/21/5/1234"></div></article>
      <article class="booth-cell"><div><img alt="Sample B" src="/Spa/BoothImage/22/5/1234"></div></article>
      <article class="booth-cell" style="display:none"><div>Hidden</div></article>`;
    }, 100);
  });
  const first = await page.evaluate(readCompanies);
  assert.equal(first.status, "ready");
  assert.equal(first.more, true);
  assert.equal(first.rows.length, 1);
  const { thumbnailUrl, ...entry } = first.rows[0];
  assert.match(thumbnailUrl, /^data:image\/jpeg;base64,/);
  assert.deepEqual(entry, {
    boothId: "21",
    name: "サンプルＡ",
    space: "4321",
    hall: "西3·4",
    circleUrl: origin + "/booth/21",
  });
  const next = await page.evaluate(readCompanies, { next: true });
  assert.equal(await page.locator("main").evaluate((el) => el.scrollTop), 160);
  assert.deepEqual(next.rows.at(-1), {
    boothId: "22",
    name: "Sample B",
    space: "080",
    hall: "南3·4",
    circleUrl: origin + "/booth/22",
    thumbnailUrl: "",
  });
  assert.deepEqual(requests.sort(), [
    "/Spa/BoothImage/21/5/1234",
    "/Spa/BoothImage/22/5/1234",
    "/booth/list",
  ]);
  for (const [html, status] of [
    ["<input type=password>", "login"],
    ["429 Too Many Requests", "limited"],
    ["該当なし", "empty"],
  ]) {
    await page.setContent(html);
    assert.deepEqual(await page.evaluate(readCompanies), {
      status,
      rows: [],
      more: false,
    });
  }
});
