import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("catalog arrows follow wrapped cards without taking over other controls", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import CatalogGrid from "/src/CatalogGrid.jsx";
    const rows = Array.from({length: 9}, (_, id) => ({
      id, name: "Circle "+id, hall:"西1", day:1, space:id===3?"a01ab":"a01a",
      pr:id===0?["data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="]:[]
    }));
    createRoot(document.querySelector("main")).render(React.createElement(CatalogGrid, {
      rows, pendingAt:5, onOpen:b=>document.querySelector("dialog").showModal(),
      star:b=>window.starred=b.id,
    }));
    window.addEventListener("keydown", e => window.cancelled=e.defaultPrevented);
  `;
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    envFile: false,
    build: { write: false, rolldownOptions: { input: "keyboard-test" } },
    plugins: [
      {
        name: "keyboard-test",
        resolveId: (id) => (id === "keyboard-test" ? id : null),
        load: (id) => (id === "keyboard-test" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><input><main style="width:550px"></main><dialog><button>OK</button></dialog>',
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
  const open = (id) => `[data-cut-id="${id}"] .cg-open`;
  async function press(key, selector, handled = false) {
    await page.keyboard.press(key);
    assert.equal(await page.evaluate(() => window.cancelled), handled, key);
    assert.equal(
      await page.locator(selector + ":focus").count(),
      1,
      key + " " + selector,
    );
  }
  await page.locator(open(0)).waitFor();
  await page.focus("input");
  await press("ArrowDown", "input");
  await press("Tab", open(0));
  await press("ArrowLeft", open(0));
  await press("Shift+ArrowRight", open(0));
  await press("/", open(0));
  await page.locator(open(0)).dispatchEvent("keydown", {
    key: "ArrowRight",
    isComposing: true,
  });
  assert.equal(await page.evaluate(() => window.cancelled), false);
  assert.equal(await page.locator(open(0) + ":focus").count(), 1);
  const before = await page.locator(open(4)).boundingBox();
  await page.locator(".cg-pr img").dispatchEvent("error");
  await page.locator(".cg-pr .cg-fallback").waitFor();
  assert.deepEqual(await page.locator(open(4)).boundingBox(), before);
  await press("ArrowRight", ".cg-pr", true);
  await page.keyboard.press("Enter");
  await page.locator(".cg-pr img").waitFor();
  await press("ArrowRight", open(1), true);
  await press("ArrowDown", open(4), true);
  await press("ArrowLeft", open(3), true);
  await press("ArrowRight", open(4), true);
  await press("ArrowRight", open(5), true);
  await page.keyboard.press("Enter");
  await press("ArrowRight", "dialog button");
  await page.keyboard.press("Escape");
  await press("Tab", '[data-cut-id="5"] .cg-mark button');
  await press("ArrowLeft", '[data-cut-id="5"] .cg-mark button');
  await page.keyboard.press("Space");
  assert.equal(await page.evaluate(() => window.starred), 5);
  await page.evaluate(
    () => (document.querySelector("main").style.width = "275px"),
  );
  await page.focus(open(1));
  await press("ArrowUp", open(0), true);
});
