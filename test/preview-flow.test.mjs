import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("AB preview keeps keyboard control after a button reaches either end and restores focus on close", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {ImagePreview} from "/src/ImagePreview.jsx";
    import {Art} from "/src/Art.jsx";
    const b = {name:"Test", thumbnailUrl:"/a.svg", secondThumbnailUrl:"/b.svg"};
    createRoot(document.querySelector("main")).render(
      React.createElement(ImagePreview, null, React.createElement(Art, {b, standalone:true}))
    );
  `;
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: {
      write: false,
      rolldownOptions: {
        input: "preview-test",
        output: { codeSplitting: false },
      },
    },
    plugins: [
      {
        name: "preview-test",
        resolveId: (id) => (id === "preview-test" ? id : null),
        load: (id) => (id === "preview-test" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (r) =>
    r.request().url().endsWith(".svg")
      ? r.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="160"><rect width="100" height="160"/></svg>',
        })
      : r.fulfill({
          contentType: "text/html",
          body: "<!doctype html><main></main>",
        }),
  );
  await page.goto("http://preview.invalid/");
  await page.addStyleTag({
    content: readFileSync("src/menu-reader.css", "utf8"),
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const art = page.locator("button.art");
  const zoom = page.locator(".mr-zoom[open]");
  const buttons = zoom.locator(".mr-zoom-bar button");
  async function check(side, width = "100%") {
    const photo = zoom.locator(`img[src="/${side}.svg"]`);
    await photo.evaluate((img) => img.decode());
    await page.waitForFunction(
      (width) => document.querySelector(".mr-zoom img")?.style.width === width,
      width,
    );
    assert.ok(
      await zoom.evaluate((el) => el.contains(document.activeElement)),
      "keyboard focus left the preview",
    );
  }
  await art.locator("img").last().click();
  await check("b");
  await page.keyboard.press("=");
  await check("b", "150%");
  await buttons.first().click();
  await check("a");
  assert.ok(await buttons.first().isDisabled());
  await page.keyboard.press("ArrowRight");
  await check("b");
  await page.keyboard.press("ArrowLeft");
  await check("a");
  await buttons.nth(1).click();
  await check("b");
  assert.ok(await buttons.nth(1).isDisabled());
  await page.keyboard.press("ArrowLeft");
  await check("a");
  await page.keyboard.press("Escape");
  await zoom.waitFor({ state: "hidden" });
  assert.ok(
    await art.evaluate((el) => el === document.activeElement),
    "Escape did not return focus to opener",
  );
  await page.keyboard.press("Enter");
  await check("a");
  await zoom.locator("img").dblclick();
  await check("a", "250%");
  await page.keyboard.press("0");
  await check("a");
  await buttons.last().click();
  await zoom.waitFor({ state: "hidden" });
  assert.ok(await art.evaluate((el) => el === document.activeElement));
  assert.deepEqual(errors, []);
});
