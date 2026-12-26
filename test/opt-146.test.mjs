import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("only the focused map consumes arrow keys, leaving page scroll and input navigation intact", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const entry = "venue-focus-test";
  const { output } = await build({
    envFile: false,
    logLevel: "error",
    build: {
      write: false,
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
    plugins: [
      {
        name: entry,
        resolveId: (id) => (id === entry ? id : null),
        load: (id) =>
          id === entry
            ? `
              import React from "react";
              import { createRoot } from "react-dom/client";
              import Venue from "/src/Venue.jsx";
              window.view = { current: null };
              createRoot(document.querySelector("#map")).render(
                React.createElement(Venue, { booths: [], purchases: [], event: "C109", scope: "focus", day: 1, printView: window.view })
              );
            `
            : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  await page.route("**/*", (route) =>
    route.request().isNavigationRequest()
      ? route.fulfill({
          contentType: "text/html",
          body: `<!doctype html>
            <style>body{min-height:300vh}.cm-venue{width:800px;height:400px}</style>
            <div class="canvas"><button id="control">Control</button><div id="map"></div></div>`,
        })
      : route.abort(),
  );
  await page.goto("http://venue.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((item) => item.isEntry).code,
  });
  const map = page.locator(".cm-venue");
  await page.waitForFunction(() => window.view?.current?.rect);
  const viewport = () => page.evaluate(() => window.view.current.rect);
  await page.evaluate(() => {
    window.addEventListener("keydown", (event) => {
      window.lastKey = event;
    });
  });
  const press = async (key) => {
    await page.keyboard.press(key);
    return page.evaluate(() => window.lastKey.defaultPrevented);
  };
  await map.focus();
  const start = await viewport();
  assert.equal(await press("ArrowDown"), true);
  assert.equal(await press("Shift+ArrowRight"), true);
  await page.waitForFunction((x) => window.view.current.rect.x > x, start.x);
  const moved = await viewport();
  assert.equal(Math.round(((moved.y - start.y) * 400) / start.h), 48);
  assert.equal(Math.round(((moved.x - start.x) * 800) / start.w), 160);
  assert.equal(await press("Control+ArrowLeft"), false);
  await map.blur();
  assert.equal(
    await page.evaluate(() => document.activeElement.tagName),
    "BODY",
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  assert.equal(
    await press("ArrowDown"),
    false,
    "body must retain native scroll",
  );
  await page.waitForFunction(() => window.scrollY > 0);
  await page.locator("#control").focus();
  assert.equal(await press("ArrowRight"), false);
  const input = page.locator(".cv-find input");
  await input.fill("ABC");
  assert.equal(await press("ArrowLeft"), false);
  assert.equal(await input.evaluate((node) => node.selectionStart), 2);
  assert.deepEqual(await viewport(), moved);
});
