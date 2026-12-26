import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("virtual catalog preserves keyboard focus across distant wheel scrolls", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import CatalogGrid from "/src/CatalogGrid.jsx";
    const rows = Array.from({length: 1000}, (_, i) => ({
      id: i+1, name: "Circle "+(i+1), hall:"西1", day:1, space:"a01a"
    }));
    createRoot(document.querySelector("main")).render(React.createElement(CatalogGrid, { rows }));
  `;
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    envFile: false,
    build: { write: false, rolldownOptions: { input: "opt-145" } },
    plugins: [
      {
        name: "opt-145",
        resolveId: (id) => (id === "opt-145" ? id : null),
        load: (id) => (id === "opt-145" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 720 } });
  await page.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><main style="width:550px"></main>',
    }),
  );
  await page.goto("http://catalog.invalid/");
  await page.addStyleTag({
    content: output.find((f) => f.fileName.endsWith(".css")).source,
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const card = (id) => page.locator(`[data-cut-id="${id}"] .cg-open`);
  const focused = () =>
    page.evaluate(
      () => document.activeElement.closest("[data-cut-id]")?.dataset.cutId,
    );
  // wheel() returns before the compositor finishes scrolling. A target
  // can already be mounted in the overscan while the wheel is still active.
  const wheel = async (delta) => {
    await page.evaluate(() => {
      window.scrolled = new Promise((resolve) =>
        document.addEventListener("scrollend", () => resolve(true), {
          once: true,
        }),
      );
    });
    await page.mouse.wheel(0, delta);
    await page.waitForFunction(() => window.scrolled, null, { timeout: 5000 });
  };
  await page.mouse.move(220, 300);
  for (const [start, delta, target, direction] of [
    [6, 100000, 1000, 1],
    [995, -100000, 1, -1],
  ]) {
    await card(start).focus();
    await wheel(delta);
    await card(target).waitFor();
    assert.ok(
      await card(target).evaluate(
        (el) =>
          el.getBoundingClientRect().top < innerHeight &&
          el.getBoundingClientRect().bottom > 0,
      ),
    );
    assert.equal(await focused(), String(start));
    assert.ok((await page.locator(".cg-card").count()) < 150);
    for (let step = 1; step <= 20; step++) {
      await page.keyboard.press(direction > 0 ? "ArrowDown" : "ArrowUp");
      const id = start + step * 4 * direction;
      assert.equal(await focused(), String(id));
      assert.ok(
        await card(id).evaluate(
          (el) =>
            el.getBoundingClientRect().top < innerHeight &&
            el.getBoundingClientRect().bottom > 0,
        ),
      );
    }
    if (direction > 0) {
      await wheel(100000);
      await card(995).waitFor();
    }
  }
});
