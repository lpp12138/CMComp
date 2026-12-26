import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("keyboard history removal and map day restoration", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import Venue from "/src/Venue.jsx";
    import {saveSearch} from "/src/searchHistory.js";
    const root = createRoot(document.getElementById("app"));
    const booth = {id:"b", name:"Lemon Garden", hall:"东7", space:"A01a", day:2, marked:true};
    function render(day) {
      window.mapDay = day;
      root.render(React.createElement(Venue, {
        day, onDay:render, booths:day===2?[booth]:[], purchases:[], event:"C109", scope:"test"
      }));
    }
    window.saveSearch = saveSearch;
    window.seed = () => {
      saveSearch("last",1);
      saveSearch("Lemon Garden",2);
      saveSearch("first",1);
    };
    seed();
    render(1);
  `;
  const { output } = await build({
    define: { "import.meta.env.MODE": JSON.stringify("production") },
    logLevel: "error",
    envFile: false,
    build: {
      write: false,
      rolldownOptions: {
        input: "history-test",
        output: { codeSplitting: false },
      },
    },
    plugins: [
      {
        name: "history-test",
        resolveId: (id) => (id === "history-test" ? id : null),
        load: (id) => (id === "history-test" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><style>.cm-venue{width:800px;height:500px}</style><div id="app"></div>',
    }),
  );
  await page.goto("http://history.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const input = page.locator(".cv-find input");
  const remove = page.locator(".recent-pick + button");
  const clear = page.locator(".recent-searches header button");
  const focused = (item) =>
    item.evaluate((el) => el === document.activeElement);
  await t.test("remove first, last and only entry", async () => {
    await input.focus();
    await remove.first().press("Enter");
    assert.equal(await remove.count(), 2);
    assert.ok(await focused(remove.first()));
    await remove.last().press("Enter");
    assert.ok(await focused(remove.first()));
    await remove.first().press("Enter");
    assert.ok(await focused(input));
    assert.equal(await remove.count(), 0);
  });
  await t.test("clear all", async () => {
    await page.evaluate(() => window.seed());
    await input.click();
    await clear.press("Enter");
    assert.ok(await focused(input));
    assert.equal(await remove.count(), 0);
  });
  await t.test("select a day 2 name while viewing day 1", async () => {
    await page.evaluate(() => window.seed());
    await input.click();
    await page
      .locator(".recent-pick")
      .filter({ hasText: "Lemon Garden" })
      .press("Enter");
    assert.equal(await page.evaluate(() => window.mapDay), 2);
    assert.match(await page.locator(".cv-info").innerText(), /Lemon Garden/);
    assert.equal(await input.inputValue(), "Lemon Garden");
  });
  await t.test("all-day history stays on the current day", async () => {
    await page.evaluate(() => window.saveSearch("Lemon", 0));
    await input.focus();
    await page.locator(".recent-pick").first().press("Enter");
    assert.equal(await page.evaluate(() => window.mapDay), 2);
    assert.equal(await input.inputValue(), "Lemon");
    assert.match(await page.locator(".cv-info").innerText(), /Lemon Garden/);
  });
  await t.test(
    "desk history still locates an address across days",
    async () => {
      await page.evaluate(() => window.saveSearch("东 A01a", 1));
      await input.focus();
      await page.locator(".recent-pick").first().press("Enter");
      assert.equal(await page.evaluate(() => window.mapDay), 1);
      assert.match(await page.locator(".cv-info").innerText(), /A01/);
      assert.equal(await input.inputValue(), "东 A01a");
    },
  );
  assert.deepEqual(errors, []);
});
