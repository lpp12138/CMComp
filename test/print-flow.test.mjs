import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";

test("purchase sheet preview follows export scope and matches the single PNG", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = String.raw`
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {PrintMap} from "/src/PrintMap.jsx";
    import {newPage} from "/src/printDocument.js";
    import {purchaseRows} from "/src/purchaseExport.js";
    const booths=[{id:"a",day:1,hall:"East",space:"A01",name:"Sample"}];
    const items=[{boothId:"a",name:"Book",price:500,quantity:1}];
    const days={1:{booths,rows:purchaseRows({booths,items},1)}};
    const pages=[newPage(1,"blank"),newPage(1,"list")];
    const draft={current:{key:JSON.stringify(["C109","test",false]),present:{pages,active:1}}};
    const draw=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,...args){
      if (/^\d+ \/ \d+$/.test(text)) this.canvas.dataset.footer=text;
      return draw.call(this,text,...args);
    };
    createRoot(document.getElementById("app")).render(React.createElement(PrintMap,{
      event:"C109",scope:"test",team:false,day:1,days,draft
    }));
  `;
  const cacheDir = await mkdtemp(join(tmpdir(), "cm-print-flow-"));
  const server = await createServer({
    cacheDir,
    mode: "pages",
    optimizeDeps: {
      entries: ["src/PrintMap.jsx"],
      include: ["react-dom/client"],
    },
    server: { host: "127.0.0.1", port: 0, hmr: false },
    plugins: [
      {
        name: "print-flow-test",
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
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(6000);
  const url = server.resolvedUrls.local[0] + "probe";
  await page.route("**/*", (r) =>
    r.request().url().startsWith(server.resolvedUrls.local[0])
      ? r.continue()
      : r.abort(),
  );
  await page.route(url, (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<div id="app"></div><script type="module" src="/probe.js"></script>',
    }),
  );
  await page.goto(url);
  const preview = page.locator(".static-page canvas");
  const scope = page.getByLabel("导出页");
  await preview.waitFor();
  assert.equal(await preview.getAttribute("data-footer"), "2 / 2");
  await scope.selectOption("one");
  await page.getByLabel("导出格式").selectOption("png");
  // Hold PNG encoding open so cancellation is deterministic on fast machines.
  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      HTMLCanvasElement.prototype.toBlob = encode;
      window.releaseEncoding = () => encode.apply(this, args);
    };
  });
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.locator(".print-save .primary").click();
  await page.waitForFunction(() => !!window.releaseEncoding);
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await page.evaluate(() => window.releaseEncoding());
  await page.getByText("已取消导出").waitFor();
  assert.equal(downloads, 0);
  const file = page.waitForEvent("download");
  await page.locator(".print-save .primary").click();
  const png = await (await file).path();
  assert.equal((await file).suggestedFilename(), "C109-Day1-print-p2.png");
  await page.getByText("已请求下载").waitFor();
  const repeat = page.waitForEvent("download");
  await page.getByRole("button", { name: "重新下载" }).click();
  assert.deepEqual(
    await readFile(await (await repeat).path()),
    await readFile(png),
  );
  const expected = await preview.evaluate((c) => c.toDataURL().split(",")[1]);
  assert.ok(
    (await readFile(png)).equals(Buffer.from(expected, "base64")),
    "preview differs from downloaded PNG",
  );
  assert.equal(await preview.getAttribute("data-footer"), "1 / 1");
  await scope.selectOption("all");
  await page.locator('.static-page canvas[data-footer="2 / 2"]').waitFor();
});
