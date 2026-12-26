import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("offline pack estimates the pending download and can resume after cache cleanup", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const modules = {
    "quota-test": `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {OfflinePack} from "/src/OfflinePack.jsx";
      const t={id:"test",name:"Demo",booths:[1,2,3].map(day=>({
        id:String(day), day, name:"Demo"+day, imageUrl:"https://test.invalid/"+day,
      }))};
      window.actions=[];
      window.free=1024;
      Object.defineProperty(navigator, "storage", {value:{
        estimate:async()=>({quota:10485760,usage:10485760-window.free})
      }});
      createRoot(document.querySelector("#app")).render(React.createElement(OfflinePack,{t}));
    `,
    "./menuCache.js": `
      export const clearMenuCache=async()=>{actions.push("clear");window.free=10485760};
      export async function updateTrip(t, {selectedBooths}) {
        actions.push(selectedBooths.map(b=>b.id));
        if(actions.length===1) throw new DOMException("", "QuotaExceededError");
        return new Set();
      }
    `,
    "./offlineScopes.js": `
      export const loadScopeSummaries=async()=>[],saveScope=async()=>"pack",
      loadScope=async()=>null,removeScope=async()=>{};
    `,
    "./offline.js": `
      export const packKeys=async()=>actions.length === 3
        ? ["https://test.invalid/1","https://test.invalid/2"]
        : ["https://test.invalid/1"],
      packedImage=async()=>new Blob([new Uint8Array(524288)]),
      tripImages=(t,starred,booths)=>booths.map(b=>b.imageUrl),
      clearPacks=async()=>{throw Error("must preserve downloads")};
    `,
    "./i18n.js": 'export const tr=x=>x, locale="zh-CN"',
    "./circle.js": "export const swatches=[]",
  };
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: "quota-test" } },
    plugins: [
      {
        name: "quota-test",
        enforce: "pre",
        resolveId: (id) => (Object.hasOwn(modules, id) ? id : null),
        load: (id) => modules[id] ?? null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", offline: true });
  page.setDefaultTimeout(6000);
  await page.setContent('<div id="app"></div>');
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const button = (name) => page.getByRole("button", { name });
  const download = button("下载缺少的图片");
  await page.waitForFunction(
    () => document.querySelectorAll("button:enabled").length >= 3,
  );
  await page.getByText(/预计下载约 1 MB/).waitFor();
  await page.getByText(/可用空间约 1 KB/).waitFor();
  await button("缩小范围").click();
  assert.ok(
    await page
      .locator("select")
      .first()
      .evaluate((el) => el === document.activeElement),
  );
  await page.locator("select").first().selectOption("2");
  await page.getByText(/预计下载约 512 KB/).waitFor();
  await page.evaluate(() => {
    window.free = 10485760;
  });
  await download.click();
  await page.getByText("设备存储空间不足", { exact: true }).waitFor();
  const resume = button("清理自动缓存并继续下载");
  await resume.click();
  assert.deepEqual(await page.evaluate(() => actions), [["2"]]);
  page.once("dialog", (dialog) => dialog.accept());
  await resume.click();
  await page.waitForFunction(() => actions.length === 3);
  assert.deepEqual(await page.evaluate(() => actions), [["2"], "clear", ["2"]]);
  await page.getByText("离线资料已备妥").waitFor();
  await page.evaluate(() => {
    navigator.storage.estimate = async () => {
      throw Error("Unavailable");
    };
  });
  await button("保存社团资料").click();
  await page.getByText("社团资料已保存").waitFor();
  await page.getByText(/可用空间约/).waitFor({ state: "hidden" });
  await page.getByText(/预计下载约 512 KB/).waitFor();
  assert.ok(await button("更新图片").isEnabled());
});
