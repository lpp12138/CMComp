import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { build } from "vite";

test("MenuZoom combines pinch, pan and wheel events per frame and cancels stale input", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium and playwright-core first");
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    plugins: [
      {
        name: "zoom-fixture",
        resolveId(id) {
          if (["zoom-fixture", "./i18n.js", "./menuCache.js"].includes(id))
            return "\0" + id;
        },
        load(id) {
          if (id === "\0./i18n.js") return "export const tr = x => x";
          if (id === "\0./menuCache.js")
            return "export const useMenuImage = x => x";
          if (id === "\0zoom-fixture")
            return `
          import React from "react";
          import {createRoot} from "react-dom/client";
          import {MenuZoom} from "/src/MenuZoom.jsx";
          const stories = [1,2].map(id => ({id, name: String(id), imageUrl: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='400'/>"}));
          function App(){
            const [index, move] = React.useState(0);
            return React.createElement(MenuZoom,{stories,index,move,label:"gallery"});
          }
          createRoot(document.body).render(React.createElement(App));
        `;
        },
      },
    ],
    build: {
      write: false,
      outDir: "output/opt-185-unused",
      rollupOptions: { input: "zoom-fixture" },
    },
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.on("pageerror", (e) => t.diagnostic(String(e)));
  await page.route("**/*", (r) =>
    r.fulfill({ contentType: "text/html", body: "<body></body>" }),
  );
  await page.goto("https://zoom.test/");
  page.setDefaultTimeout(5000);
  await page.addStyleTag({
    content:
      ".mr-zoom-pane{width:400px;height:400px;overflow:auto;scrollbar-width:none} img{display:block}",
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((x) => x.type === "chunk").code,
  });
  await page.waitForSelector(".mr-zoom-pane img");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const result = await page.evaluate(async () => {
    const pane = document.querySelector(".mr-zoom-pane");
    const { left, top } = pane.getBoundingClientRect();
    const frame = () => new Promise(requestAnimationFrame);
    await frame();
    let writes = 0,
      reads = 0;
    for (const key of ["scrollBy", "scrollTo", "getBoundingClientRect"]) {
      const original = pane[key].bind(pane);
      pane[key] = (...args) => {
        if (key === "getBoundingClientRect") reads++;
        else writes++;
        return original(...args);
      };
    }
    pane.setPointerCapture = () => {};
    const touch = (type, pointerId, x, y) =>
      pane.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId,
          pointerType: "touch",
          clientX: left + x,
          clientY: top + y,
        }),
      );
    const wheel = (direction = 1) =>
      pane.dispatchEvent(
        new WheelEvent("wheel", {
          bubbles: true,
          cancelable: true,
          deltaY: (-Math.log(2) * 500 * direction) / 100,
          clientX: left + 100,
          clientY: top + 150,
        }),
      );
    const snapshot = () => [
      reads,
      writes,
      pane.scrollLeft,
      pane.scrollTop,
      pane.querySelector("img").offsetWidth,
    ];
    touch("pointerdown", 1, 150, 200);
    touch("pointerdown", 2, 250, 200);
    reads = 0;
    for (let i = 1; i <= 50; i++) {
      touch("pointermove", 1, 150 - i, 200 + i);
      touch("pointermove", 2, 250 + i, 200 + i);
    }
    const before = writes;
    await frame();
    const pinch = snapshot();
    touch("lostpointercapture", 2, 300, 250);
    reads = writes = 0;
    for (let i = 1; i <= 50; i++) touch("pointermove", 1, 100 - i, 250 - i);
    await frame();
    const pan = snapshot();
    reads = writes = 0;
    for (let i = 0; i < 100; i++) wheel();
    await frame();
    const zoom = snapshot();
    for (let i = 0; i < 100; i++) wheel();
    document.querySelectorAll(".mr-zoom-bar button")[1].click();
    await frame();
    await frame();
    const reset = snapshot().slice(2);
    // Frame times are diagnostic only, since host load varies.
    const gaps = [];
    let previous = await frame();
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 100; j++) wheel(i % 2 ? -1 : 1);
      const now = await frame();
      gaps.push(Math.round(now - previous));
      previous = now;
    }
    return { before, pinch, pan, zoom, reset, gaps };
  });
  t.diagnostic(JSON.stringify(result));
  assert.equal(result.before, 0);
  assert.deepEqual(result.pinch, [1, 1, 200, 150, 800]);
  assert.ok(result.pan[0] <= 1);
  assert.deepEqual(result.pan.slice(1), [1, 250, 200, 800]);
  assert.deepEqual(result.zoom, [1, 1, 600, 550, 1600]);
  assert.deepEqual(result.reset, [0, 0, 400]);
});
