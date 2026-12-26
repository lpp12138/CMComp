import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("arrow navigation stays on the correct circle across virtual rows, PR, double desks and both ends", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  // 81 lines at four tracks each. The middle line contains a double desk,
  // a single desk and its promotion. The following line starts at booth 162.
  const entry = "virtual-keyboard-test";
  const fixture = `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import CatalogGrid from "/src/CatalogGrid.jsx";
    const rows = Array.from({length: 322}, (_, i) => ({
      id: "c"+i, name: "Circle "+i, hall: "西1", day: 1,
      space: i===160 ? "a01ab" : "a01a",
      pr: i===161 ? ["data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="] : []
    }));
    window.actions = [];
    createRoot(document.querySelector("main")).render(React.createElement(CatalogGrid, {
      rows, positionRef: React.createRef(),
      onOpen: b => window.actions.push(["open", b.id]),
      star: b => window.actions.push(["star", b.id]),
    }));
  `;
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    envFile: false,
    build: { write: false, rolldownOptions: { input: entry } },
    plugins: [
      {
        name: entry,
        resolveId: (id) => (id === entry ? id : null),
        load: (id) => (id === entry ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 600, height: 600 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(5000);
  await page.route("**/*", (route) =>
    route.request().resourceType() === "document"
      ? route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><main style="width:550px"></main>',
        })
      : route.abort(),
  );
  await page.goto("http://catalog.invalid/");
  await page.addStyleTag({
    content: output.find((f) => f.fileName.endsWith(".css")).source,
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const open = (i) => `[data-cut-id="c${i}"] .cg-open`;
  async function check(selector) {
    // Wait for the scroll handler and its next React commit. Losing the
    // active button to an unmounted row must not silently reset navigation.
    const state = await page.evaluate(async (selector) => {
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      const active = document.activeElement;
      const rect = active.getBoundingClientRect();
      return {
        correct: active.matches(selector),
        actual: active.closest(".cg-card")?.dataset.cutId ?? active.className,
        visible: rect.top < innerHeight && rect.bottom > 0,
        mounted: document.querySelectorAll(".cg-card").length,
      };
    }, selector);
    assert.ok(state.correct, `expected ${selector}, got ${state.actual}`);
    assert.ok(state.visible, `focus moved off screen at ${selector}`);
    assert.ok(
      state.mounted < 120,
      `mounted ${state.mounted} cards at ${selector}`,
    );
  }
  const press = (key) => page.keyboard.press(key);
  async function move(key, count, target) {
    for (let i = 0; i < count; i++) await press(key);
    await check(open(target));
  }

  await page.focus(open(0));
  await move("ArrowLeft", 1, 0);
  await move("ArrowUp", 1, 0);
  for (let row = 4; row <= 40; row += 4) await move("ArrowDown", 4, row * 4);
  assert.equal(await page.locator(open(0)).count(), 0);
  await move("ArrowRight", 1, 161);
  await press("ArrowRight");
  await check(".cg-pr");
  await move("ArrowRight", 1, 162);
  await press("Enter");
  await move("ArrowDown", 3, 174);
  for (let row = 48; row <= 80; row += 4)
    await move("ArrowDown", 4, row * 4 - 2);
  await move("ArrowRight", 3, 321);
  await move("ArrowRight", 1, 321);
  await move("ArrowDown", 1, 321);
  await press("Tab");
  await check('[data-cut-id="c321"] .cg-mark button');
  await press("Space");
  await press("Shift+Tab");
  await move("ArrowLeft", 3, 318);
  for (let row = 76; row >= 44; row -= 4) await move("ArrowUp", 4, row * 4 - 2);
  await move("ArrowUp", 4, 160);
  // The double desk's center is between columns one and two. Move right
  // to the third column before returning to the first line.
  await move("ArrowRight", 1, 161);
  for (let row = 36; row >= 0; row -= 4) await move("ArrowUp", 4, row * 4 + 2);
  await move("ArrowLeft", 2, 0);
  await press("Enter");
  assert.deepEqual(await page.evaluate(() => window.actions), [
    ["open", "c162"],
    ["star", "c321"],
    ["open", "c0"],
  ]);
});
