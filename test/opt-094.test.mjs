import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("venue history finds the same circle at its saved day's desk after remount", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import Venue from "/src/Venue.jsx";
    import {saveSearch} from "/src/searchHistory.js";
    const root = createRoot(document.querySelector("#app"));
    saveSearch("青空工房", 0);
    saveSearch("青空工房", 1);
    saveSearch("青空工房", 2);
    function render(day) {
      document.body.dataset.day = day;
      const space = day === 1 ? "A01a" : "A02a";
      const booths = [{id: String(day), day, hall: "东7", space, name: "青空工房", marked: true}];
      root.render(React.createElement(Venue, {
        event: "C109", scope: "history", purchases: [], booths, day, onDay: render
      }));
    }
    render(1);
  `;
  const id = "venue-history-test";
  const { output } = await build({
    logLevel: "error",
    envFile: false,
    build: {
      write: false,
      rolldownOptions: { input: id, output: { codeSplitting: false } },
    },
    plugins: [
      {
        name: id,
        resolveId: (name) => (name === id ? id : null),
        load: (name) => (name === id ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><style>.cm-venue{width:800px;height:500px}</style><div id="app" class="canvas"></div>',
    }),
  );
  await page.goto("http://venue-history.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((file) => file.isEntry).code,
  });

  const input = page.locator(".cv-find input");
  for (const [label, day, desk] of [
    ["Day 2", "2", "A02a"],
    ["全部", "2", "A02a"],
    ["Day 1", "1", "A01a"],
  ]) {
    await input.click();
    await page.locator(".recent-pick").filter({ hasText: label }).click();
    await page.locator(".cv-info > b").waitFor();
    assert.equal(await page.locator("body").getAttribute("data-day"), day);
    assert.equal(await input.inputValue(), "青空工房");
    assert.equal(
      await page.locator(".cv-info > b").textContent(),
      "东7 " + desk + " · 青空工房",
    );
    assert.deepEqual(errors, []);
  }
});
