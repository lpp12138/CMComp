import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";
import { mockCatalogExtension } from "./catalog-extension-fixture.mjs";

test("browsing settings share view and PR choices while paging applies only to circles", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const entry = "browsing-test.jsx";
  const { output } = await build({
    logLevel: "error",
    envFile: false,
    build: {
      write: false,
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
    plugins: [
      {
        name: entry,
        resolveId: (id) => (id === entry ? id : null),
        load: (id) =>
          id === entry
            ? `
          import React, {useState} from "react";
          import {createRoot} from "react-dom/client";
          import {BrowsingSettings} from "/src/BrowsingSettings.jsx";
          import {Circles} from "/src/Circles.jsx";
          import {Companies} from "/src/Companies.jsx";
          import {useCompanies} from "/src/useCompanies.js";
          import {missingCompanies} from "/src/companies.js";
          window.turns = [];
          const feed = {
            keyword:"", day:1, more:true, frame:{more:true},
            next:lead=>turns.push(["circles",!!lead]),
          };
          function App() {
            const [directory,open] = useState(false);
            const [company,setCompany] = useState(false);
            const companies = useCompanies(true, true, company, [], React.useRef(null));
            const [reading,setReading] = useState(false);
            const [hideList,setHideList] = useState(false);
            return <>
              <button onClick={()=>open(!directory)}>switch</button>
              <button onClick={()=>setCompany(!company)}>companies</button>
              {company ? <Companies rows={missingCompanies([], 1)} day={1} feed={companies} entries={new Map()}/> : directory ?
                <Circles online filter={{}} feed={feed} change={()=>{}} results={[]} booths={[]} items={[]} /> :
                <BrowsingSettings {...{reading,setReading,hideList,setHideList}} />}
              <output>{JSON.stringify([reading,hideList])}</output>
            </>;
          }
          createRoot(document.querySelector("main")).render(<App />);
        `
            : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(4000);
  await page.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><main></main>",
    }),
  );
  const companyRequests = [];
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", (route) => {
    const { action, next } = route.request().postDataJSON();
    assert.equal(action, "companies");
    companyRequests.push(next);
    return route.fulfill({
      json: next
        ? {
            status: "ready",
            snapshot: true,
            rows: [{ boothId: "11", name: "Example booth" }],
            more: false,
          }
        : { status: "loading", progress: 71, more: true },
    });
  });
  await page.goto("http://settings.invalid/");
  for (const file of output.filter((asset) => asset.fileName.endsWith(".css")))
    await page.addStyleTag({ content: file.source });
  await page.addScriptTag({
    type: "module",
    content: output.find((file) => file.isEntry).code,
  });
  const mode = page.getByLabel("社团展示方式");
  const count = page.getByLabel("社团 PR 数量");
  const toggle = page.getByText("switch");
  assert.equal(await mode.inputValue(), "large");
  assert.equal(await count.inputValue(), "3");
  await mode.selectOption("small");
  await count.selectOption("0");
  await page.getByLabel("品书浏览方式").selectOption("continuous");
  await page.getByLabel("地图摊位列表").selectOption("hide");
  assert.equal(await page.locator("output").innerText(), "[true,true]");
  await toggle.click();
  const directory = page.locator(".wc-view select").first();
  assert.equal(await directory.inputValue(), "small");
  assert.equal(await count.inputValue(), "0");
  await directory.selectOption("list");
  await toggle.click();
  assert.equal(await mode.inputValue(), "list");
  assert.equal(await count.count(), 0);
  await page.getByText(/详细列表不显示 PR 图片/).waitFor();
  await mode.selectOption("large");
  assert.equal(await count.inputValue(), "0");
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function () {
      Storage.prototype.setItem = save;
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await count.selectOption("1");
  await page.getByRole("alert").waitFor();
  assert.equal(await count.inputValue(), "0");
  await count.selectOption("2");
  assert.equal(await page.getByRole("alert").count(), 0);
  assert.equal(await page.evaluate(() => localStorage["cmcomp.pr"]), "2");

  const paging = page.getByLabel("目录翻页方式");
  const bookmarks = page.getByLabel("社团目录浮动书签");
  assert.equal(await paging.inputValue(), "auto");
  assert.equal(await bookmarks.inputValue(), "show");
  await page.setViewportSize({ width: 320, height: 800 });
  assert.ok(
    await page
      .locator(".browsing-settings")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await page.evaluate(() => {
    localStorage["cmcomp.directory.bookmarks.personal.day.1"] = JSON.stringify([
      {
        id: "c1",
        day: 1,
        filter: { day: 1 },
        query: "",
        context: "saved",
        part: 0,
      },
    ]);
  });
  await paging.selectOption("manual");
  await bookmarks.selectOption("hide");
  await page.getByText(/社团目录底部点击.*企业摊始终自动加载/).waitFor();
  await page.getByText(/保留已存书签/).waitFor();
  const load = page.getByRole("button", { name: "加载下一屏" });
  const company = page.getByRole("button", { name: "companies", exact: true });
  const checkCompanies = async () => {
    await company.click();
    await page.locator(".company-grid").getByText("Example booth").waitFor();
    assert.equal(await load.count(), 0);
    assert.deepEqual(companyRequests, [false, true]);
    await company.click();
  };
  const wheel = async () => {
    await load.dispatchEvent("wheel", { deltaY: 150 });
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
  };
  await toggle.click();
  assert.equal(await page.locator(".db-tools").count(), 0);
  await wheel();
  assert.deepEqual(await page.evaluate(() => turns), []);
  await load.click();
  assert.deepEqual(await page.evaluate(() => turns), [["circles", false]]);
  await toggle.click();
  // Manual paging applies only to circles. Companies finish without input.
  assert.deepEqual(companyRequests, []);
  await checkCompanies();
  assert.equal(await paging.inputValue(), "manual");
  await paging.selectOption("auto");
  await bookmarks.selectOption("show");
  await toggle.click();
  await page.getByLabel("添加书签").waitFor();
  await page.locator(".db-arrow.db-turn").waitFor();
  await page.getByLabel("删除书签").click();
  await page.locator(".db-arrow").waitFor({ state: "detached" });
  await wheel();
  await toggle.click();
  assert.deepEqual(await page.evaluate(() => turns), [
    ["circles", false],
    ["circles", true],
  ]);
  // Changing the circle paging preference must not restart the company feed.
  await checkCompanies();
});
