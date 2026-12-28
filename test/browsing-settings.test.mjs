import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("browsing settings and the directory share view and PR choices across navigation", async (t) => {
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
          function App() {
            const [directory,open] = useState(false);
            const [reading,setReading] = useState(false);
            const [hideList,setHideList] = useState(false);
            return <>
              <button onClick={()=>open(!directory)}>switch</button>
              {directory ?
                <Circles filter={{}} feed={{}} change={()=>{}} results={[]} booths={[]} items={[]} /> :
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
  await page.goto("http://settings.invalid/");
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
});
