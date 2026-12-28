import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { build } from "vite";

test("settings keep the assistant closed after a failed cache save and allow retry", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const modules = {
    "settings-test": `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {LocalSettings} from "/src/LocalSettings.jsx";
      window.actions = [];
      function App() {
        const [section,select] = React.useState("model");
        return React.createElement(LocalSettings, {
          section, select, options:{model:"old"},
          save: value => actions.push(["saved", value.model]),
          onChat: () => actions.push(["opened"]),
        });
      }
      createRoot(document.querySelector("#app")).render(React.createElement(App));
    `,
    "./menuCache.js": `
      export const menuCacheDays=[30,180], menuCacheLimits=[128,256];
      export const menuCachePolicy=()=>({enabled:true,maxMB:256,days:180});
      export const menuCacheStats=async()=>({count:0,bytes:0});
      export const clearMenuCache=async()=>{};
      export function saveMenuCachePolicy(policy) {
        actions.push(["cache",policy.days]);
        window.pending = Promise.withResolvers();
        return pending.promise;
      }
    `,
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
    build: { write: false, rolldownOptions: { input: "settings-test" } },
    plugins: [
      {
        name: "settings-test",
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
  const actions = () => page.evaluate(() => window.actions);
  const open = page.getByRole("button", { name: "保存并打开品书助手" });
  await page.getByLabel("模型名称").fill("updated");
  await page.getByRole("tab", { name: "缓存" }).click();
  await page.getByLabel("保留期限").selectOption("30");
  await page.getByRole("tab", { name: "模型" }).click();
  await open.click();
  assert.ok(await open.isDisabled());
  assert.deepEqual(await actions(), [["cache", 30]]);
  await page.evaluate(() =>
    window.pending.reject(new Error("cache unavailable")),
  );
  const alert = page.getByRole("alert");
  await alert.waitFor();
  assert.match(await alert.innerText(), /缓存设置未能完全应用/);
  assert.deepEqual(await actions(), [["cache", 30]]);
  await open.click();
  assert.deepEqual(await actions(), [
    ["cache", 30],
    ["cache", 30],
  ]);
  await page.evaluate(() => window.pending.resolve());
  await alert.waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
  assert.deepEqual(await actions(), [
    ["cache", 30],
    ["cache", 30],
    ["saved", "updated"],
    ["opened"],
  ]);
});
