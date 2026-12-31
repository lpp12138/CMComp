import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { build } from "vite";

test("settings tabs follow layout changes and consume only matching arrows", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const modules = {
    "tabs-160-test": `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {LocalSettings} from "/src/LocalSettings.jsx";
      window.keys = [];
      document.addEventListener("keydown", e=>keys.push(e.defaultPrevented));
      function App() {
        const [section,select] = React.useState("model");
        return React.createElement(LocalSettings, {
          section, select, options:{model:"old"},
        });
      }
      createRoot(document.querySelector("#app")).render(React.createElement(App));
    `,
    "./menuCache.js": `
      export const menuCachePolicy=()=>({}), saveMenuCachePolicy=()=>{};
    `,
    "./CacheSettings.jsx": "export const CacheSettings=()=>null",
    "./i18n.js": 'export const tr=x=>x, locale="zh-CN"',
    "./runtime.js": "export const desktop=false,mobile=false,modelProxy=false",
    "./offline.js": 'export const tripImageCache="fixture"',
    "./events.js": 'export const activeEvent=()=>"fixture"',
    "./agent.js":
      "export const agentRequest=()=>{throw Error('Unexpected request')}",
    "../agent/mcpTools.js": "export const tools=[]",
    "./SearchHistorySettings.jsx": "export const SearchHistorySettings=()=>null",
    "./OfflinePack.jsx": "export const OfflinePack=()=>null",
    "./ModelPicker.jsx": "export const ModelPicker=()=>null",
    "./XConnection.jsx": "export const XConnection=()=>null",
    "./SheetsTeam.jsx": "export const GoogleOAuthSettings=()=>null",
    "./Preferences.jsx":
      "export const Preferences=()=>null,LanguagePreference=()=>null",
  };
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: "tabs-160-test" } },
    plugins: [
      {
        name: "tabs-160-test",
        enforce: "pre",
        resolveId: (id) => (Object.hasOwn(modules, id) ? id : null),
        load: (id) => modules[id] ?? null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", offline: true });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent('<div id="app"></div>');
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  await page.addStyleTag({
    content: output.find((f) => f.fileName.endsWith(".css")).source,
  });
  const list = page.getByRole("tablist");
  const tabs = list.getByRole("tab");
  await tabs.first().focus();
  const last = (await tabs.count()) - 1;
  assert.equal(await tabs.last().getAttribute("id"), "tab-updates");
  async function press(key, consumed, index) {
    await page.keyboard.press(key);
    assert.equal(await page.evaluate(() => window.keys.pop()), consumed, key);
    assert.equal(
      await tabs.nth(index).getAttribute("aria-selected"),
      "true",
      key,
    );
    assert.ok(
      await tabs.nth(index).evaluate((el) => el === document.activeElement),
      key,
    );
  }
  for (const width of [741, 740, 741]) {
    const vertical = width > 740;
    const orientation = vertical ? "vertical" : "horizontal";
    await page.setViewportSize({ width, height: 800 });
    await page
      .locator(`[role=tablist][aria-orientation=${orientation}]`)
      .waitFor();
    const first = await tabs.first().boundingBox();
    const second = await tabs.nth(1).boundingBox();
    assert.equal(second.y > first.y, vertical);
    assert.equal(second.x > first.x, !vertical);
    const [active, inactive] = vertical
      ? [
          ["ArrowUp", "ArrowDown"],
          ["ArrowLeft", "ArrowRight"],
        ]
      : [
          ["ArrowLeft", "ArrowRight"],
          ["ArrowUp", "ArrowDown"],
        ];
    for (const key of inactive) await press(key, false, 0);
    await press(active[0], true, last);
    await press(active[1], true, 0);
    await press(active[1], true, 1);
    await press("End", true, last);
    await press("Home", true, 0);
  }
  assert.deepEqual(errors, []);
});
