import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { build } from "vite";

test("offline snapshot still renders the previous poster after failed update and reload", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { OfflinePack } from '/src/OfflinePack.jsx';
    import { packKeys } from '/src/offline.js';
    window.keys = packKeys;
    const version = location.search.slice(1);
    const t = { event:'C109', id:'demo', personal:true, booths:[
      {id:'a',name:'Test 29',day:2,hall:'东1',space:'イ29b',imageUrl:'https://pack.invalid/'+version+'.png'}
    ]};
    createRoot(document.body).render(React.createElement(OfflinePack,{t}));
  `;
  const { output } = await build({
    logLevel: "error",
    configFile: false,
    envFile: false,
    build: { write: false, rolldownOptions: { input: "offline-fixture" } },
    plugins: [{
      name: "offline-fixture",
      resolveId(id) { if (id === "offline-fixture") return id; },
      load(id) { if (id === "offline-fixture") return fixture; },
    }],
  });
  const bundle = output.find((chunk) => chunk.isEntry).code;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", viewport: {width:390,height:844} });
  page.setDefaultTimeout(6000);
  const picture = async (width) => Buffer.from(await page.evaluate((width) => {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = 12;
    return c.toDataURL().split(",")[1];
  }, width), "base64");
  const oldImage = await picture(12);
  const replacement = await picture(24);
  const requests = [];
  let online = true;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "pack.invalid") return route.abort();
    if (url.pathname === "/")
      return route.fulfill({contentType:"text/html",body:'<body><script type="module" src="/ui.js"></script>'});
    if (url.pathname === "/ui.js") return route.fulfill({ contentType: "text/javascript", body: bundle });
    requests.push(url.pathname);
    if (!online) return route.abort();
    return route.fulfill({ contentType: "image/png", body: url.pathname === "/old.png" ? oldImage : replacement });
  });
  const download = page.getByRole("button", {name: "下载缺少的图片"});
  const summary = page.locator(".offline-scope-saved summary");
  async function storedPoster(width) {
    await summary.click();
    const image = page.locator(".offline-scope-saved img");
    await image.scrollIntoViewIfNeeded();
    await image.evaluate((element) => element.decode());
    assert.equal(await image.evaluate((element) => element.naturalWidth), width);
  }
  await page.goto("https://pack.invalid/?old");
  await download.click();
  await page.getByText("离线资料已备妥").waitFor();
  await storedPoster(12);
  online = false;
  await page.goto("https://pack.invalid/?new");
  await download.click();
  await page.getByText("重试", {exact:true}).waitFor();
  await page.reload();
  await storedPoster(12);
  assert.deepEqual(requests, ["/old.png", "/new.png"]);
  online = true;
  await download.click();
  await page.getByText("离线资料已备妥").waitFor();
  await page.reload();
  await storedPoster(24);
  assert.deepEqual(await page.evaluate(() => window.keys()),["https://pack.invalid/new.png"]);
});
