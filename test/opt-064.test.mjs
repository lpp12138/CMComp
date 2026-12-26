import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { build } from "vite";

test("Reader keyboard navigation moves the action with the selected booth", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Playwright Chromium first");
  const bundle = await build({
    configFile: false,
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      rolldownOptions: { output: { codeSplitting: false } },
      lib: { entry: "reader064", formats: ["es"] },
    },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    plugins: [
      {
        name: "reader064",
        resolveId(id) {
          if (id === "virtual:native-session" || id === "virtual:mobile-reader")
            return id;
          if (id.endsWith("reader064")) return "reader064";
        },
        load(id) {
          if (id === "virtual:native-session" || id === "virtual:mobile-reader")
            return "export const runCatalog = null; export default undefined";
          if (id !== "reader064") return;
          return `
          import React from "react";
          import { createRoot } from "react-dom/client";
          import MenuReader from "/src/MenuReader.jsx";
          createRoot(document.querySelector("main")).render(React.createElement(MenuReader, {
            booths: ["A", "B", "C"].map(id => ({id, name:id, day:1, description:"long ".repeat(800)})),
            onOpen: b => window.opened = b.id,
            onAdd: b => window.added = b.id,
          }));
        `;
        },
      },
    ],
  });
  const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 420, height: 640 } });
  page.setDefaultTimeout(12000);
  await page.route("**/*", (r) =>
    r.request().isNavigationRequest()
      ? r.fulfill({ contentType: "text/html", body: "<main></main>" })
      : r.abort(),
  );
  await page.goto("http://localhost/");
  await page.addStyleTag({
    content: output.find((f) => f.fileName.endsWith(".css")).source,
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.type === "chunk").code,
  });
  const cards = page.locator(".mr-story");
  await cards.first().locator(".mr-name").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => window.opened), "B");
  await cards.nth(1).locator(".mr-actions .primary").focus();
  await page.keyboard.press("j");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => window.added), "C");
  assert.equal(
    await cards.last().evaluate((c) => c.parentElement.scrollTop - c.offsetTop),
    0,
  );
  await page.keyboard.press("k");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await cards.first().locator(".primary:focus").count(), 1);
  await page.locator(".mr-pane").focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator(".mr-pane:focus").count(), 1);
});
