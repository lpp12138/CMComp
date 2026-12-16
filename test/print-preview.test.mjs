import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";

// Mount the controlled preview with a known viewport. Inspect the world
// coordinates accepted by the caller, not merely a CSS zoom transformation.
test("print viewport pans, zooms at the cursor, pinches and resets without encoding files", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {PrintPreview} from "/src/PrintPreview.jsx";
    import {preset} from "/src/venueData.js";
    const options={edge:2048,day:1,floor:1,detail:true,layers:preset("browse"),marked:new Map(),closed:[],blockades:[],enabled:[],rows:[],tr:s=>s};
    const initial={x:218,y:269,w:278,h:140};
    function App(){
      const [rect,update]=React.useState(initial);
      window.rect=rect;
      return React.createElement(PrintPreview,{rect,options,onChange:update,onReset:()=>update(initial),grid:{cols:2,rows:2}});
    }
    createRoot(document.getElementById("app")).render(React.createElement(App));
  `;
  const cacheDir = await mkdtemp(join(tmpdir(), "cm-print-test-"));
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
  // Successful refinement composites each page onto the preview canvas.
  await page.waitForFunction(
    () =>
      document.querySelector(".print-surface canvas").width > 0 &&
      document
        .querySelector(".print-surface canvas")
        .getContext("2d")
        .getImageData(1, 1, 1, 1).data[3] === 255,
  );
  const box = await surface.boundingBox();
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2;
  const state = () => page.evaluate(() => window.rect);
  assert.equal(await page.locator(".print-cuts>div").count(), 4);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 60, cy);
  await page.mouse.up();
  const before = await state();
  assert.ok(before.x < 218);
  await page.mouse.wheel(0, -180);
  await page.waitForFunction(() => window.rect.w < 278);
  const after = await state();
  const anchor = 0.5 + 60 / box.width;
  assert.ok(
    Math.abs(before.x + anchor * before.w - after.x - anchor * after.w) < 0.4,
  );
  await page.keyboard.press("Home");
  assert.equal((await state()).w, 278);
  await page.keyboard.press("ArrowLeft");
  assert.ok((await state()).x < 218);
  await page.getByRole("button", { name: "放大" }).click();
  assert.ok((await state()).w < 278);
  await page.getByRole("button", { name: "适应窗口" }).click();
  assert.equal((await state()).w, 278);
  const client = await page.context().newCDPSession(page);
  const points = (delta) =>
    [-1, 1].map((direction, i) => ({
      x: cx + direction * delta,
      y: cy,
      id: i + 1,
    }));
  for (const [type, d] of [
    ["touchStart", 30],
    ["touchMove", 55],
    ["touchEnd", 0],
  ])
    await client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: d ? points(d) : [],
    });
  await page.waitForFunction(() => window.rect.w < 200);
  assert.ok(Math.abs((await state()).w / (await state()).h - 278 / 140) < 1e-6);
  await page.setViewportSize({ width: 350, height: 620 });
  assert.ok((await surface.boundingBox()).width < 350);
  assert.equal(await page.locator(".print-preview [role=status]").count(), 0);
  assert.equal(await page.evaluate(() => window.encoded), 0);
});
