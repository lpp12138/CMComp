import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { build } from "vite";

test("reader preferences gate background work and restore the saved booth only when enabled", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const entry = "menu-reader-settings-test";
  const modules = {
    [entry]: `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import MenuReader from "/src/MenuReader.jsx";
      import {MenuReaderSettings} from "/src/MenuReaderSettings.jsx";
      import "/src/settings.css";
      const root = createRoot(document.querySelector("main"));
      const booths = ["a","b","c"].map(id => ({
        id,name:id,day:1,imageUrl:"https://example.org/" + id,description:"test ".repeat(300)
      }));
      window.settings = () => root.render(React.createElement(MenuReaderSettings));
      window.reader = () => {
        window.cuts = [];
        window.preload = [];
        root.render(React.createElement(MenuReader,{booths,onUpdated:()=>{}}));
      };
      window.settings();
    `,
    "./useVisibleCuts.js": `
      export const missingVisibleCut = b => !!b;
      export const fetchVisibleCuts = async ([b]) => { cuts.push(b.id); return {}; };
    `,
    "./menuCache.js": `
      export const useMenuImage = () => undefined;
      export const cacheMenuImage = url => preload.push(url);
    `,
    "./i18n.js": "export const tr=t=>t",
  };
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: {
      write: false,
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
    plugins: [
      {
        name: entry,
        enforce: "pre",
        resolveId: (id) => (Object.hasOwn(modules, id) ? id : null),
        load: (id) => modules[id] ?? null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 680 } });
  page.setDefaultTimeout(3500);
  await page.route("**/*", (r) =>
    r.fulfill({ contentType: "text/html", body: "<main></main>" }),
  );
  await page.goto("http://localhost/");
  await page.addStyleTag({
    content: output.find((f) => f.fileName.endsWith(".css")).source,
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const options = page.getByRole("checkbox");
  const current = page.locator('.mr-story[aria-current="true"] .mr-name');
  const cursor = "cmcomp.reader.personal.1.cursor";
  await options.first().waitFor();
  assert.equal(await options.count(), 3);
  for (const option of await options.all()) assert.ok(await option.isChecked());
  await page.evaluate(() => window.reader());
  await page.waitForFunction(() => cuts.length && preload.length);
  assert.deepEqual(await page.evaluate(() => [cuts, preload]), [
    ["a"],
    ["https://example.org/b"],
  ]);
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction((key) => localStorage[key] === '"b"', cursor);
  await page.evaluate(() => window.settings());
  await options.first().waitFor();
  await page.evaluate(() => {
    window.realSet = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw Error("full");
    };
  });
  await options.first().click();
  await page.getByRole("alert").waitFor();
  assert.ok(await options.first().isChecked());
  await page.evaluate(() => (Storage.prototype.setItem = window.realSet));
  for (const option of await options.all()) await option.uncheck();
  await page.evaluate(() => window.reader());
  await current.waitFor();
  assert.equal(await current.textContent(), "a");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  assert.equal(await current.textContent(), "c");
  await page.keyboard.press("m");
  await page.locator('.mr-seen[aria-pressed="true"]').waitFor();
  await page.waitForTimeout(600);
  assert.deepEqual(await page.evaluate(() => [cuts, preload]), [[], []]);
  assert.equal(await page.evaluate((key) => localStorage[key], cursor), '"b"');
  await page.evaluate(() => window.settings());
  await options.first().check();
  await page.evaluate(() => window.reader());
  await current.waitFor();
  assert.equal(await current.textContent(), "b");
  assert.equal(
    await page
      .locator('.mr-story[aria-label="c"] .mr-seen')
      .getAttribute("aria-pressed"),
    "true",
  );
});
