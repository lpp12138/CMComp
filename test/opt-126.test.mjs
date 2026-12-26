import test from "node:test";
import { existsSync } from "node:fs";
import { build } from "vite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

test("WalkPanel touch targets wrap without misdirecting taps on narrow screens", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp126-"));
  const entry = resolve("u126-fixture.jsx");
  let browser;
  try {
    const { output } = await build({
      configFile: false,
      cacheDir,
      logLevel: "error",
      plugins: [
        {
          name: "fixture",
          resolveId(id) {
            if (id === entry) return id;
          },
          load(id) {
            if (id === entry)
              return `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import './src/style.css';
  import './src/next.css';
  import './src/field.css';
  import './src/venue.css';
  import {WalkPanel} from './src/Overview.jsx';
  const points=['东','西','A','B','C','D','E','InternationalVisitorInformationDesk'.repeat(3),'出口'].map((name,id)=>({name,code:'p'+id,id:'p'+id}));
  const route={metres:80,order:points,legs:[{a:points[0],b:points.at(-1),metres:80,edges:points.slice(1).map(b=>({b}))}]};
  window.hit=[];
  createRoot(document.querySelector('#root')).render(<WalkPanel points={points} route={route} settings={{mode:'short',start:'p0',end:'p8',via:[],closed:[],avoid:[],barriers:[]}} pending={[]} jump={p=>window.hit.push(p.id)} />);
  `;
          },
        },
      ],
      build: { write: false, minify: false, rollupOptions: { input: entry } },
    });
    const css = output
      .filter((x) => x.fileName.endsWith(".css"))
      .map((x) => x.source)
      .join("\n");
    const js = output.find((x) => x.isEntry).code;
    browser = await chromium.launch({ headless: true });
    for (const width of [320, 390]) {
      const page = await browser.newPage({
        viewport: { width, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      page.on("pageerror", console.error);
      await page.route("**/*", (r) =>
        r.request().isNavigationRequest()
          ? r.fulfill({
              contentType: "text/html",
              body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div class="atlas" id="root" style="width:100vw;height:100vh;position:relative"></div>',
            })
          : r.abort(),
      );
      await page.goto("http://localhost/");
      await page.addStyleTag({ content: css });
      await page.addScriptTag({ content: js, type: "module" });
      const steps = page.locator(".atlas-leg-step");
      await steps.last().waitFor({ timeout: 6000 });
      const stats = await steps.evaluateAll((els) => {
        const r = els.map((e) => e.getBoundingClientRect()),
          leg = els[0].closest(".atlas-leg");
        const range = document.createRange();
        range.selectNodeContents(els.at(-1));
        return {
          coarse: matchMedia("(pointer:coarse)").matches,
          minWidth: Math.min(...r.map((x) => x.width)),
          minHeight: Math.min(...r.map((x) => x.height)),
          rows: new Set(r.map((x) => x.top)).size,
          overflow: leg.scrollWidth - leg.clientWidth,
          longLines: range.getClientRects().length,
        };
      });
      t.diagnostic(JSON.stringify({ width, ...stats }));
      for (let i = 0; i < 8; i++) await steps.nth(i).tap({ timeout: 3000 });
      const hits = await page.evaluate(() => window.hit);
      assert.deepEqual(
        hits,
        Array.from({ length: 8 }, (_, i) => "p" + i),
      );
      assert.ok(
        stats.coarse &&
          stats.minWidth >= 44 &&
          stats.minHeight >= 44 &&
          stats.rows > 1 &&
          stats.overflow <= 1 &&
          stats.longLines > 1,
      );
      await page.close();
    }
  } finally {
    await browser?.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
