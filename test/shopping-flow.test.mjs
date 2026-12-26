import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("booth totals follow consecutive quantity and partial purchase edits, including zero", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { flushSync } from "react-dom";
    import { BoothOrder } from "/src/Shopping.jsx";
    const root = createRoot(document.getElementById("app"));
    window.draw = (quantity, purchased, progress) => {
      const booth = { id: "b", day: 1, progress };
      const rows = [{ boothId: "b", name: "Book", price: 1200, quantity, purchased }];
      flushSync(() => root.render(React.createElement(BoothOrder, { booth, rows })));
    };
  `;
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    envFile: false,
    build: { write: false, rolldownOptions: { input: "shopping-test" } },
    plugins: [
      {
        name: "shopping-test",
        resolveId: (id) => (id === "shopping-test" ? id : null),
        load: (id) => (id === "shopping-test" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  await page.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await page.goto("http://shopping.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  await page.waitForFunction(() => !!window.draw);
  const summaries = await page.evaluate(() =>
    [
      [2, null, "pending"],
      [2, null, "bought"],
      [3, 1, "bought"],
      [3, 0, "bought"],
    ].map((args) => {
      draw(...args);
      return Array.from(
        document.querySelectorAll(
          ".booth-order > strong, .booth-order > small",
        ),
        (el) => el.textContent,
      );
    }),
  );
  assert.deepEqual(summaries, [
    ["整摊合计 · ¥2,400"],
    ["整摊合计 · ¥2,400", "已买齐"],
    ["整摊合计 · ¥3,600", "待购 2 件 · ¥2,400"],
    ["整摊合计 · ¥3,600", "待购 3 件 · ¥3,600"],
  ]);
});
