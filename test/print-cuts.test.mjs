import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";

test("print zoom reads missing visible desks, retries login, ignores image refreshes and cancels hidden pages", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
 import React from "react";
 import {createRoot} from "react-dom/client";
 import {usePrintCuts} from "/src/usePrintCuts.js";
 import {desks} from "/src/venueData.js";
 const center=desks.get("ケ54");
 const options={floor:1,edge:2048,day:1,detail:true,layers:{thumbnails:true},marked:new Map(),islands:{codes:new Set(["ケ54"])}};
 window.calls=[];
 const onViewport=({day,codes,force,retry,signal})=>{
    window.calls.push({day,codes,force,retry});
    if(window.calls.length===1)return {status:"login"};
    return new Promise(resolve=>signal.addEventListener("abort",()=>{
      window.cancelled=true;
      resolve({status:"ready"});
    }));
 };
 function App(){
   const [size,zoom]=React.useState(280);
   const [opts,update]=React.useState(options);
   const [team,shared]=React.useState(false);
   const rect={x:center.x-size/2,y:center.y-size/2,w:size,h:size};
   const {state,retry}=usePrintCuts({options:opts,rect,team,onViewport});
   Object.assign(window,{zoom,update,shared,retry,options});
   return React.createElement("button",{onClick:retry},state||"ready");
 }
 createRoot(document.getElementById("app")).render(React.createElement(App));
 `;
  const cacheDir = await mkdtemp(join(tmpdir(), "cm-print-cuts-"));
  const server = await createServer({
    cacheDir,
    mode: "pages",
    optimizeDeps: {
      entries: ["src/usePrintCuts.js"],
      include: ["react-dom/client", "react"],
    },
    server: { host: "127.0.0.1", port: 0, hmr: false },
    plugins: [
      {
        name: "print-cuts-test",
        resolveId: (id) => (id === "/probe.js" ? id : null),
        load: (id) => (id === "/probe.js" ? fixture : null),
      },
    ],
  });
  await server.listen();
  t.after(async () => {
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const url = server.resolvedUrls.local[0] + "probe";
  await page.route(url, (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<div id="app"></div><script type="module" src="/probe.js"></script>',
    }),
  );
  await page.goto(url);
  await page.getByText("ready").waitFor();
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => window.calls), []);
  await page.evaluate(() => window.zoom(22));
  await page.getByText("login").click();
  await page.getByText("loading").waitFor();
  await page.evaluate(() =>
    window.update({
      ...window.options,
      marked: new Map([
        ["ケ54", [{ space: "ケ54a", day: 1, thumbnailUrl: "blob:partial" }]],
      ]),
    }),
  );
  await page.waitForTimeout(200);
  assert.deepEqual(await page.evaluate(() => window.calls), [
    { day: 1, codes: ["ケ54"], force: false, retry: false },
    { day: 1, codes: ["ケ54"], force: true, retry: true },
  ]);
  await page.evaluate(() => window.update(null));
  await page.waitForFunction(() => window.cancelled);
  await page.evaluate(() => {
    window.shared(true);
    window.update(window.options);
  });
  await page.waitForTimeout(160);
  assert.equal(await page.evaluate(() => window.calls.length), 2);
});
