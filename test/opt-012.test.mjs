import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

const booths = [
  { id: "a", x: 50, y: 50, name: "Alpha", space: "A01a" },
  { id: "b", x: "50.000", y: 50, name: "Beta", space: "A01b" },
  { id: "c", x: 75, y: 70, name: "Gamma", space: "C02" },
  { id: "d", x: null, y: 0, name: "Missing" },
];

test("custom coordinates group equivalent numbers and preserve booth order", async () => {
  const { groupPins } = await import("../src/groupPins.js");
  const origin = { id: "e", x: 0, y: 0 };
  const near = { id: "f", x: 50, y: 50.001 };
  const rows = [...booths, origin, near, { x: 1 }, { x: "", y: 1 }];
  assert.deepEqual(
    [...groupPins(rows).values()],
    [booths.slice(0, 2), [booths[2]], [origin], [near]],
  );
});

test("custom map selects each co-located booth and pans without pin commits", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import Venue from "/src/Venue.jsx";
    import "/src/venue.css";
    window.commits = 0;
    window.selected = [];
    const props = {
      booths: ${JSON.stringify(booths)}, day: 1, purchases: [], event: "C109",
      scope: "pins", onSelect: id => selected.push(id),
      imageUrl: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='100' height='100'/%3E",
    };
    const root = createRoot(document.querySelector(".canvas"));
    window.refresh = patch => root.render(React.createElement(Venue, Object.assign(props, patch)));
    refresh({});
  `;
  const { output } = await build({
    logLevel: "error",
    envFile: false,
    build: {
      write: false,
      rolldownOptions: { input: "pins-test", output: { codeSplitting: false } },
    },
    plugins: [
      {
        name: "pins-test",
        enforce: "pre",
        resolveId: (id) => (id === "pins-test" ? id : null),
        load: (id) => (id === "pins-test" ? fixture : null),
        transform(code, id) {
          if (id.endsWith("/CustomPins.jsx"))
            return code.replace(
              /function CustomPins\([^)]*\) \{/,
              "$& React.useLayoutEffect(() => { window.commits++; });",
            );
        },
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><div class="canvas"></div>',
    }),
  );
  await page.goto("http://venue.invalid/");
  for (const file of output.filter((f) => f.fileName.endsWith(".css")))
    await page.addStyleTag({ content: file.source });
  await page.addStyleTag({
    content:
      ".cv-frame,.cm-venue{width:800px!important;height:500px!important;flex:none}",
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  await page.locator(".cv-groups button").last().click();
  await page.waitForFunction(
    () => document.querySelector(".cv-paper img")?.naturalWidth,
  );
  const pins = page.locator(".cv-paper .cv-pin");
  assert.equal(await pins.count(), 2);
  for (const name of ["Alpha", "Beta"]) {
    await pins.first().click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: new RegExp(name) })
      .click();
  }
  await pins.first().press("Enter");
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await pins.last().click();
  assert.deepEqual(await page.evaluate(() => selected), ["a", "b", "c"]);
  const bounds = await page.locator(".cm-venue").boundingBox();
  const start = (await pins.first().boundingBox()).x;
  const commits = await page.evaluate(() => window.commits);
  assert.ok(commits > 0);
  await page.mouse.move(bounds.x + 125, bounds.y + 210);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 205, bounds.y + 210, { steps: 12 });
  await page.mouse.up();
  await page.waitForFunction(
    (start) =>
      document.querySelector(".cv-paper .cv-pin").getBoundingClientRect().x >
      start + 60,
    start,
  );
  const delta = (await page.evaluate(() => window.commits)) - commits;
  t.diagnostic(`CustomPins commits for 12 drag steps: ${delta}`);
  assert.equal(delta, 0);
  await page.evaluate(() => refresh({ placing: true }));
  await page.locator(".is-placing .cv-pin").first().waitFor();
  assert.equal(await pins.first().isDisabled(), true);
  assert.deepEqual(errors, []);
});
