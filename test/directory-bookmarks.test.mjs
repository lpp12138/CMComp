import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("bookmarks restore local filters, isolate workspaces and handle missing targets and full storage", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {Circles} from "/src/Circles.jsx";
    const booths = Array.from({length:160}, (_,i) => ({
      id:"b"+i, name:"Circle "+i, day:i%2+1, hall:"西1", space:"A"+i
    }));
    function App(){
      const [filter,change] = React.useState({day:1});
      const [scope,swap] = React.useState("one");
      const [removed,remove] = React.useState(null);
      Object.assign(window,{change,swap,remove});
      return React.createElement(Circles, {
        scope,filter,change,feed:{},online:false,onQuery:()=>{},prefs:{},
        results:booths.filter(b=>b.day===filter.day && b.id!==removed),
        booths,items:[],Art:()=>null
      });
    }
    createRoot(document.getElementById("app")).render(React.createElement(App));
  `;
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: "bookmark-fixture" } },
    plugins: [
      {
        name: "bookmark-fixture",
        resolveId: (id) =>
          [
            "bookmark-fixture",
            "virtual:native-session",
            "virtual:mobile-reader",
          ].includes(id)
            ? id
            : null,
        load: (id) =>
          id === "bookmark-fixture"
            ? fixture
            : id.startsWith("virtual:")
              ? "export function runCatalog(){}"
              : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());

  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 320, height: 720 },
  });
  page.setDefaultTimeout(4500);
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><div id="app"></div>',
    }),
  );
  await page.goto("http://library.invalid/");
  await page.addStyleTag({
    content: output.find((f) => f.fileName.endsWith(".css")).source,
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const add = page.locator(".db-tools button").first();
  const menu = page.locator(".db-tools button").last();
  const first = page.locator(".db-jump").first();
  await add.click();
  await page.locator(".wc-view select").first().selectOption("list");
  await page.evaluate(() => change({ day: 2 }));
  await page.locator('[data-cut-id="b1"]').waitFor();
  await add.click();
  await menu.click();
  assert.equal(await page.locator(".db-jump").count(), 2);
  await page.locator(".db-jump").last().click();
  await page.locator('[data-cut-id="b0"] .dir-main:focus').waitFor();
  await page.evaluate(() => swap("two"));
  await menu.click();
  assert.equal(await page.locator(".db-jump").count(), 0);
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    swap("one");
    remove("b1");
  });
  await menu.click();
  await first.click();
  await page.getByText(/当前列表中未找到书签社团/).waitFor();
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await add.click();
  await page.getByText(/无法保存书签/).waitFor();
  await menu.click();
  assert.equal(await page.locator(".db-jump").count(), 2);
});
