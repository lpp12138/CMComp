import test from "node:test";
import assert from "node:assert/strict";
import { readCompanies } from "../agent/companyReader.mjs";

const origin = "https://webcatalog.circle.ms";
test("serialized booth reader reads offscreen metadata, skips hidden cards and never fetches images itself", async (t) => {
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
          // Allow missing or invalid versions in the fallback cases.
          autoIncrement: true,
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
  assert.equal(first.total, 3);
  assert.equal(first.verified, false);
  assert.equal(first.snapshot, true);
  assert.equal(first.rows.length, 2);
  const { thumbnailUrl, ...entry } = first.rows[0];
  assert.match(thumbnailUrl, /^data:image\/jpeg;base64,/);
  assert.deepEqual(entry, {
    boothId: "21",
    name: "サンプルＡ",
    space: "4321",
    rect: [2, 65, 4, 67],
    hall: "西3·4",
    circleUrl: origin + "/booth/21",
  });
  assert.equal(await page.locator("main").evaluate((el) => el.scrollTop), 0);
  assert.deepEqual(first.rows.at(-1), {
    boothId: "22",
    name: "Sample B",
    space: "080",
    rect: [3, 19, 5, 20],
    hall: "南3·4",
    circleUrl: origin + "/booth/22",
    thumbnailUrl: "",
  });
  assert.deepEqual(requests.sort(), [
    "/Spa/BoothImage/21/5/1234",
    "/Spa/BoothImage/22/5/1234",
    "/booth/list",
  ]);
  await page.evaluate(() => {
    document.documentElement.lang = "ja-JP";
    document.querySelector("main").style.height = "420px";
    document
      .querySelector("main")
      .prepend(document.querySelectorAll("article")[1]);
  });
  const source = (lastModified, displayNumber, acceptLanguage = "ja") => ({
    lastModified,
    acceptLanguage,
    boothInfo: {
      booths: [21, 22].map((boothId) => ({ boothId, displayNumber })),
    },
  });
  async function check(bases, label) {
    await page.evaluate(async (bases) => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("BoothBaseDatabase240");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction("boothBase", "readwrite");
      const store = tx.objectStore("boothBase");
      store.clear();
      for (const base of bases) store.add(base);
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    }, bases);
    const { rows } = await page.evaluate(readCompanies);
    assert.deepEqual(
      rows.map((r) => [r.boothId, r.name, r.space]),
      [
        ["22", "Sample B", "902"],
        ["21", "サンプルＡ", "902"],
      ],
      label,
    );
  }
  for (const [older, newer] of [
    [9, 10],
    ["99", "100"],
    [999999999999, 1000000000000],
    ["9999999999999999999", "10000000000000000000"],
    ["2025-01-02T00:00:00+09:00", "2025-01-01T23:00:00Z"],
  ])
    await check([source(older, 901), source(newer, 902)], String(newer));
  await check(
    [
      ...[null, undefined, "", "  ", "invalid", "2025-13-01", "2025-02-30"].map(
        (v) => source(v, 901),
      ),
      source(0, 902),
    ],
    "invalid dates",
  );
  await check([source(100, 901, "en"), source(1, 902, "ja-JP")], "language");
  await check(
    [
      { ...source(12, 901), boothInfo: { booths: {} } },
      { ...source(11, 901), boothInfo: { booths: [null] } },
      { ...source(10, 901), boothInfo: { booths: [] } },
      source(9, 902),
    ],
    "invalid newer sources",
  );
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
  // Keep the page alive across bridge calls, even past the old 10s cutoff.
  await page.setContent("<p>71 %</p>");
  await page.evaluate(() => {
    const now = Date.now;
    let elapsed = 0;
    Date.now = () => now() + (elapsed += 4000);
  });
  const waiting = await page.evaluate(readCompanies);
  assert.equal(waiting.status, "loading");
  assert.equal(waiting.progress, 71);
  assert.equal(waiting.more, true);
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 200000;
  });
  assert.deepEqual(await page.evaluate(readCompanies, { next: true }), {
    status: "timeout",
    rows: [],
    more: false,
  });
  await page.goto(origin + "/booth/list");
  const delayed = Promise.withResolvers();
  await page.route("**/Spa/BoothImage/*/5/1234", async (route) => {
    if (route.request().url().includes("/127/")) await delayed.promise;
    await route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>',
    });
  });
  await page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const req = indexedDB.open("BoothBaseDatabase240");
      req.onsuccess = () => resolve(req.result);
    });
    const tx = db.transaction("boothBase", "readwrite");
    const store = tx.objectStore("boothBase");
    store.clear();
    store.add({
      boothInfo: {
        booths: Array.from({ length: 127 }, (_, i) => ({
          boothId: i + 1,
          displayNumber: 1100 + i,
        })),
      },
    });
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
    document.querySelector("main").innerHTML = Array.from(
      { length: 15 },
      (_, i) =>
        `<article class="booth-cell"><img alt="Company ${i + 1}" src="/Spa/BoothImage/${i + 1}/5/1234"></article>`,
    ).join("");
  });
  const partial = await page.evaluate(readCompanies);
  assert.equal(partial.rows.length, 15);
  assert.equal(partial.total, 127);
  assert.equal(partial.verified, false);
  const drained = await page.evaluate(readCompanies, { next: true });
  assert.equal(
    drained.more,
    true,
    "all 15 images loaded but the list is incomplete",
  );
  await page.evaluate(() => {
    document
      .querySelector("main")
      .insertAdjacentHTML(
        "beforeend",
        Array.from(
          { length: 112 },
          (_, i) =>
            `<article class="booth-cell"><img alt="Company ${i + 16}" src="/Spa/BoothImage/${i + 16}/5/1234"></article>`,
        ).join(""),
      );
  });
  let result = await page.evaluate(readCompanies, { next: true });
  assert.equal(result.verified, true);
  assert.equal(result.snapshot, true);
  assert.equal(result.rows.length, 127);
  assert.equal(result.rows.at(-1).name, "Company 127");
  assert.equal(result.rows.at(-1).thumbnailUrl, "");
  assert.equal(result.more, true);
  delayed.resolve();
  const sent = new Set();
  for (let i = 0; i < 20; i++) {
    const images = result.rows.filter((r) => r.thumbnailUrl);
    assert.ok(images.length <= 12);
    for (const row of images) {
      assert.ok(!sent.has(row.boothId));
      sent.add(row.boothId);
    }
    if (!result.more) break;
    result = await page.evaluate(readCompanies, { next: true });
    assert.equal(result.snapshot, false);
  }
  assert.equal(result.more, false);
  assert.equal(sent.size, 127);
});
