import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("custom map pans without committing the pin buttons again", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { flushSync } from "react-dom";
    import Venue from "/src/Venue.jsx";
    const root = createRoot(document.getElementById("app"));
    window.pinCommits = 0;
    const booths = Array.from({ length: 500 }, (_, i) => ({
      id: "id" + i, name: "Name" + i, space: "S" + i,
      x: i % 25 * 4, y: Math.floor(i / 25) * 5,
    }));
    booths.push({id:"missing", name:"Missing", x:null, y:20});
    const props = {booths, purchases: [], event: "C109", scope: "test", day: 1,
      imageUrl: "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=",
      onSelect: id => window.selected = id};
    window.refresh = patch => {
      Object.assign(props, patch);
      flushSync(() => root.render(React.createElement(Venue, props)));
    };
    refresh();
  `;
  const { output } = await build({
    envFile: false,
    logLevel: "error",
    build: {
      write: false,
      rolldownOptions: {
        input: "custom-pins-test",
        output: { codeSplitting: false },
      },
    },
    plugins: [
      {
        name: "custom-pins-test",
        enforce: "pre",
        resolveId: (id) => (id === "custom-pins-test" ? id : null),
        load: (id) => (id === "custom-pins-test" ? fixture : null),
        transform(code, id) {
          if (!id.endsWith(".jsx") || !code.includes("cv-pin")) return;
          // An inline ref runs on commit each time React rebuilds this button.
          return code.replaceAll(
            'className="cv-pin"',
            'className="cv-pin" ref={node => { if (node?.closest(".cv-paper")) window.pinCommits++; }}',
          );
        },
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><style>.cm-venue{width:800px;height:500px}.cv-paper{position:absolute}.cv-pin{position:absolute}</style><div id="app"></div>',
    }),
  );
  await page.goto("http://custom-pins.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  await page.locator(".cv-groups button").last().click();
  await page.waitForFunction(
    () => document.querySelector(".cv-paper img")?.naturalWidth,
  );
  const pins = page.locator(".cv-paper button.cv-pin");
  assert.equal(await pins.count(), 500);
  const screen = await page.locator(".cm-venue").boundingBox();
  const left = () =>
    page.locator(".cv-paper").evaluate((el) => parseFloat(el.style.left));
  const start = await left();
  const initial = await page.evaluate(() => window.pinCommits);
  assert.ok(initial >= 500);
  await page.mouse.move(screen.x + 15, screen.y + 30);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(screen.x + 15 + i * 8, screen.y + 30);
    await page.waitForFunction(
      (x) =>
        Math.abs(
          parseFloat(document.querySelector(".cv-paper").style.left) - x,
        ) < 0.1,
      start + i * 8,
    );
  }
  await page.mouse.up();
  const commits = (await page.evaluate(() => window.pinCommits)) - initial;
  t.diagnostic(
    `500 pins, 10 moves, ${(await left()) - start}px pan, ${commits} pin commits`,
  );
  await pins.first().evaluate((el) => el.click());
  assert.equal(await page.evaluate(() => window.selected), "id0");
  await page.evaluate(() =>
    window.refresh({ onSelect: (id) => (window.selected = "new-" + id) }),
  );
  await pins.first().evaluate((el) => el.click());
  assert.equal(await page.evaluate(() => window.selected), "new-id0");
  await page.evaluate(() =>
    window.refresh({ booths: [{ id: "b", name: "New", x: 20, y: 30 }] }),
  );
  assert.equal(await pins.count(), 1);
  assert.equal(await pins.first().getAttribute("aria-label"), "New");
  await page.evaluate(() => window.refresh({ placing: true }));
  assert.ok(await pins.first().isDisabled());
  assert.deepEqual(errors, []);
  assert.equal(commits, 0);
});
