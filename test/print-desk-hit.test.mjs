import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";

test("print preview opens the correct split desk and ignores notes, drags and canceled gestures", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {PrintPreview} from "/src/PrintPreview.jsx";
    import {desks,preset} from "/src/venueData.js";
    window.hits=[];
    const table=desks.get("ケ54");
    const options={edge:2048,day:1,floor:1,detail:true,layers:preset("browse"),marked:new Map([[table.code,["a","b"].map(id=>({id,space:table.code+id,name:id,day:1,marked:true}))]]),closed:[],blockades:[],enabled:[],rows:[],tr:s=>s};
    const initial={x:table.x-table.w,y:table.y-table.h,w:2*table.w,h:2*table.h};
    function App(){
      const [rect,update]=React.useState(initial);
      window.rect=rect;
      return React.createElement(PrintPreview,{rect,options,onChange:update,onReset:()=>update(initial),grid:{cols:2,rows:1},onPaint:()=>window.painted=true,onBooth:b=>window.hits.push(b.id)},
        React.createElement("div",{className:"print-notes",style:{position:"absolute",left:"38%",top:"48%",width:"4%",height:"4%"}}));
    }
    createRoot(document.getElementById("app")).render(React.createElement(App));
  `;
  const cacheDir = await mkdtemp(join(tmpdir(), "cm-hit-test-"));
  const server = await createServer({
    cacheDir,
    optimizeDeps: {
      entries: ["src/PrintPreview.jsx"],
      include: ["react-dom/client"],
    },
    mode: "pages",
    server: { host: "127.0.0.1", port: 0, hmr: false },
    plugins: [
      {
        name: "test-print-preview",
        resolveId: (id) => (id === "/preview-test.js" ? id : null),
        load: (id) => (id === "/preview-test.js" ? fixture : null),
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
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 940, height: 800 },
    hasTouch: true,
  });
  page.setDefaultTimeout(5000);
  const origin = server.resolvedUrls.local[0];
  await page.route(origin + "probe", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><div id="app"></div><script type="module" src="/preview-test.js"></script>',
    }),
  );
  await page.addInitScript(() => {
    window.encoded = 0;
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      window.encoded++;
      return encode.apply(this, args);
    };
  });
  await page.goto(origin + "probe");
  const surface = page.locator(".print-surface");
  await surface.waitFor();

  await page.waitForFunction(() => window.painted);
  const box = await surface.boundingBox();
  const x = (u) => box.x + u * box.width,
    y = box.y + box.height / 2;
  await page.mouse.click(x(0.4), y);
  await page.mouse.click(x(0.32), y);
  await page.touchscreen.tap(x(0.65), y);
  await page.mouse.move(x(0.32), y);
  await page.mouse.down();
  await page.mouse.move(x(0.36), y);
  await page.mouse.move(x(0.32), y);
  await page.mouse.up();
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: x(0.62), y }],
  });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchCancel",
    touchPoints: [],
  });
  assert.deepEqual(await page.evaluate(() => window.hits), ["a", "b"]);
  assert.equal(await page.evaluate(() => window.encoded), 0);
});
