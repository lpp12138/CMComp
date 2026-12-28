import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";
import "fake-indexeddb/auto";
import { saveScope, loadScopeSummaries } from "../src/offlineScopes.js";
import { scopeKey } from "../src/offlineScope.js";

test("legacy scope labels stay readable without guessing a filter", async () => {
  const t = { id: "legacy", event: "C109", personal: true };
  const row = { id: "abc", name: "テスト" };
  const old = await saveScope(t, [row], "全部");
  const scope = {
    day: "1",
    hall: "东1",
    block: "A",
    from: "1",
    to: "3",
    query: "テスト",
    starred: true,
    color: "3",
  };
  const current = await saveScope(t, [row], "All", scopeKey(scope));
  const summaries = await loadScopeSummaries(t);
  assert.equal(summaries.find((pack) => pack.id === old).filter, undefined);
  assert.deepEqual(summaries.find((pack) => pack.id === current).filter, scope);
});

test("offline filters survive index errors and saved filters can be reused and undone without saving", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const entry = "offline-scope-reuse";
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: entry } },
    plugins: [
      {
        name: entry,
        resolveId: (id) => (id === entry ? id : null),
        load: (id) =>
          id === entry
            ? `
        import React from "react";
        import {createRoot} from "react-dom/client";
        import {OfflinePack} from "/src/OfflinePack.jsx";
        import {loadScopeSummaries} from "/src/offlineScopes.js";
        const t = {id:"test",event:"C109",personal:true,booths:[
          {id:"a",name:"Alpha",day:1,hall:"東1",space:"A12a",marked:true,color:1},
          {id:"b",name:"Beta",day:2,hall:"南1",space:"B23b",imageUrl:"https://test.invalid/b.png"}
        ]};
        window.snapshots=()=>loadScopeSummaries(t);
        createRoot(document.body).render(React.createElement(OfflinePack,{t}));
      `
            : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 320, height: 680 },
  });
  page.setDefaultTimeout(5000);
  await page.addInitScript(() => {
    if (sessionStorage.loaded) return;
    sessionStorage.loaded = "yes";
    const open = indexedDB.open.bind(indexedDB);
    const seen = new Set();
    indexedDB.open = (name, ...args) => {
      if (!seen.has(name)) {
        seen.add(name);
        throw Error("temporary storage failure");
      }
      return open(name, ...args);
    };
  });
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<body><script type="module" src="/app.js"></script>',
      });
    if (path === "/app.js")
      return route.fulfill({
        contentType: "text/javascript",
        body: output.find((o) => o.isEntry).code,
      });
    return route.abort();
  });
  await page.goto("https://test.invalid/");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const query = page.getByLabel("社团名、作者或摊位");
  const day = page.getByLabel("日期");
  await page.getByText("无法读取图片缓存").waitFor();
  await page.getByText("无法读取离线资料").waitFor();
  await query.fill("Alpha");
  await day.selectOption("1");
  await page.getByLabel("起始号").fill("12");
  await page.getByLabel("收藏色").selectOption("1");
  await button("重新加载").click();
  await page.locator('[role="alert"]').first().waitFor({ state: "hidden" });
  assert.equal(await query.inputValue(), "Alpha");
  await page.getByText(/此范围没有可下载的图片/).waitFor();
  await button("保存社团资料").click();
  await page.locator("summary").waitFor();
  const before = await page.evaluate(() => snapshots());
  await page.reload();
  await button("重置范围").click();
  await query.fill("Beta");
  await day.selectOption("2");
  await page.getByText("已下载 0 / 1").waitFor();
  await page.evaluate(() => {
    const read = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      IDBObjectStore.prototype.get = read;
      throw Error("temporary read failure");
    };
  });
  await page.locator("summary").click();
  await page.getByText("无法读取离线资料").waitFor();
  await button("重新加载").click();
  await page.locator("li").getByText(/Alpha/).waitFor();
  await button("复用筛选范围").click();
  await page.getByText(/尚未更新离线资料/).waitFor();
  assert.equal(await query.inputValue(), "alpha");
  assert.equal(await day.inputValue(), "1");
  assert.equal(await page.getByLabel("起始号").inputValue(), "12");
  assert.equal(await page.getByLabel("收藏色").inputValue(), "1");
  await button("撤销").click();
  assert.equal(await query.inputValue(), "Beta");
  assert.equal(await day.inputValue(), "2");
  assert.deepEqual(await page.evaluate(() => snapshots()), before);
});
