import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";

test("a pinch over a purchase label cancels its drag and zooms the print preview", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {PrintPreview} from "/src/PrintPreview.jsx";
    const image = new Image();
    image.src = document.createElement("canvas").toDataURL();
    const options = {
      edge: 900, day: 1, floor: 1, layers: {purchases: true}, enabled: [], tr: s=>s,
      rows: [{boothId:"a",name:"book",quantity:1}],
      paper: {image,ratio:1,booths:[{id:"a",space:"a",x:50,y:50}]}
    };
    const initial = {x:0,y:0,w:100,h:100};
    window.edits=[];
    function App(){
      const [rect,update]=React.useState(initial);
      window.rect=rect;
      return React.createElement(PrintPreview,{
        rect,options,onChange:update,onReset:()=>update(initial),grid:{cols:1,rows:1},
        positions:{a:{x:0.5,y:0.5}},onMoveCards:next=>window.edits.push(next)
      });
    }
    createRoot(document.getElementById("app")).render(React.createElement(App));
  `;
  const cacheDir = await mkdtemp(join(tmpdir(), "cm-print-label-test-"));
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
  page.setDefaultTimeout(15000);
  const origin = server.resolvedUrls.local[0];
  await page.route(origin + "probe", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><div id="app"></div><script type="module" src="/preview-test.js"></script>',
    }),
  );
  await page.goto(origin + "probe");
  const client = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) =>
    client.send("Input.dispatchTouchEvent", { type, touchPoints });
  const label = page.locator(".print-purchases button");
  const initial = await label.boundingBox();
  const a = {
    id: 1,
    x: initial.x + initial.width / 2,
    y: initial.y + initial.height / 2,
  };
  const dragged = { ...a, x: a.x - 28 };
  const b = { ...a, id: 2, x: a.x + 60 };
  const spread = { ...b, x: b.x + 44 };
  const edits = () => page.evaluate(() => window.edits.length);
  const width = () => page.evaluate(() => window.rect.w);

  await touch("touchStart", a);
  await touch("touchMove", dragged);
  assert.ok((await label.boundingBox()).x < initial.x - 20);
  assert.equal(await width(), 100);
  await touch("touchStart", dragged, b);
  assert.equal((await label.boundingBox()).x, initial.x);
  await touch("touchMove", dragged, spread);
  await touch("touchEnd");
  assert.equal(await edits(), 0);
  assert.ok(Math.abs((await width()) - (100 * 88) / 132) < 1);

  await page.getByRole("button", { name: "适应窗口" }).click();
  await label.waitFor();
  await touch("touchStart", b);
  await touch("touchStart", b, a);
  await touch("touchMove", b, dragged);
  await touch("touchEnd");
  assert.equal(await edits(), 0);
  assert.ok(Math.abs((await width()) - (100 * 60) / 88) < 1);

  await page.getByRole("button", { name: "适应窗口" }).click();
  await label.waitFor();
  await touch("touchStart", a);
  await touch("touchMove", dragged);
  await touch("touchCancel");
  assert.equal(await edits(), 0);
  await touch("touchStart", a);
  await touch("touchMove", dragged);
  await touch("touchEnd");
  assert.equal(await edits(), 1);
  assert.equal(await width(), 100);
});
