import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { build } from "vite";

test("model settings identify missing inputs, discard stale tests and reject invalid saves", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const modules = {
    "opt-131-settings-test": `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {LocalSettings} from "/src/LocalSettings.jsx";
      window.actions = [];
      function App() {
        const [section,select] = React.useState("model");
        return React.createElement(LocalSettings, {
          section, select, options:{model:"old"},
          save: value => {
            if (window.failSave) throw new Error("storage full");
            actions.push(["saved", value.base]);
          },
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
    "./agent.js": `
      export function agentRequest(route, body, signal) {
        if (route !== "chat") throw Error("Unexpected request");
        window.pendingTest = { ...Promise.withResolvers(), signal };
        return pendingTest.promise;
      }
    `,
    "../agent/mcpTools.js": "export const tools=[]",
    "./SearchHistorySettings.jsx": "export const SearchHistorySettings=()=>null",
    "./OfflinePack.jsx": "export const OfflinePack=()=>null",
    "./XConnection.jsx": "export const XConnection=()=>null",
    "./SheetsTeam.jsx": "export const GoogleOAuthSettings=()=>null",
    "./Preferences.jsx":
      "export const Preferences=()=>null,LanguagePreference=()=>null",
  };
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: {
      write: false,
      rolldownOptions: { input: "opt-131-settings-test" },
    },
    plugins: [
      {
        name: "opt-131-settings-test",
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
  const base = page.getByLabel("接口地址", { exact: true });
  const save = page.getByRole("button", { name: "保存设置" });
  const testModel = page.getByRole("button", { name: "测试模型连接" });
  const model = page.getByLabel("模型名称", { exact: true });
  const search = page.getByRole("tab", { name: "搜索" });
  const configure = page.getByRole("button", { name: "前往模型设置" });
  assert.ok(await testModel.isDisabled());
  await search.click();
  await configure.click();
  await base.and(page.locator(":focus")).waitFor();
  await base.fill("https://example.org/v1");
  await model.fill("");
  assert.ok(await testModel.isDisabled());
  await search.click();
  await configure.click();
  await model.and(page.locator(":focus")).waitFor();
  await model.fill("first");
  await testModel.click();
  await model.fill("second");
  assert.ok(await page.evaluate(() => pendingTest.signal.aborted));
  await page.evaluate(() => pendingTest.resolve({ text: "stale" }));
  await testModel.click();
  await page.evaluate(() => pendingTest.resolve({ text: "fresh" }));
  await page.getByText("已连接 · fresh").waitFor();
  await search.click();
  await page.getByText("扩词模型 · second").waitFor();
  await page.getByRole("tab", { name: "模型" }).click();
  const key = page.getByLabel("API Key", { exact: true });
  await key.fill("fixture");
  assert.equal(await page.getByText("已连接 · fresh").count(), 0);
  await page.evaluate(() => (window.failSave = true));
  await open.click();
  assert.match(
    await page.getByRole("alert").innerText(),
    /本机设置未能完全保存/,
  );
  await page.evaluate(() => (window.failSave = false));
  await base.fill("not a URL");
  assert.equal(await key.inputValue(), "");
  await page.getByText(/已清空 API Key/).waitFor();
  await save.click();
  await open.click();
  assert.deepEqual(await actions(), []);
  assert.equal(await page.getByText("已保存本机设置").count(), 0);
  for (const bad of [
    "http://example.org/v1",
    "ftp://localhost",
    "http://",
    "https:///v1",
    "https://a:99999",
    "http:example.com",
  ]) {
    await base.fill(bad);
    assert.equal(await base.getAttribute("aria-invalid"), "true");
    assert.match(await page.getByRole("alert").innerText(), /HTTP/);
    assert.ok(
      await page.getByRole("button", { name: "测试模型连接" }).isDisabled(),
    );
    assert.ok(
      await page.getByRole("button", { name: "获取模型列表" }).isDisabled(),
    );
    await open.click();
    assert.deepEqual(await actions(), []);
  }
  await page.getByRole("tab", { name: "搜索" }).click();
  await save.click();
  await base.and(page.locator(":focus")).waitFor();
  const expected = [];
  for (const good of [
    "http://localhost:11434/v1",
    "http://[::1]:8080",
    "https://example.org/v1",
    "",
  ]) {
    await base.fill(good);
    assert.equal(await page.getByRole("alert").count(), 0);
    await open.click();
    expected.push(["saved", good], ["opened"]);
    assert.deepEqual(await actions(), expected);
  }
  assert.deepEqual(errors, []);
});
