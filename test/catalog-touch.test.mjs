import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("touch directory keeps controls reachable in both grid sizes", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import "/src/style.css"; import "/src/circles.css"; import "/src/next.css";
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {flushSync} from "react-dom";
    import CatalogGrid from "/src/CatalogGrid.jsx";
    import {syncLanguage} from "/src/i18n.js";
    const root = createRoot(document.getElementById("app"));
    window.calls = [];
    window.draw = (size, placement) => {
      syncLanguage();
      const rows = Array.from({length: 10}, (_, i) => ({
        id: "b" + i, name: "Circle ".repeat(10) + i, hall: "西1", day: 1, space: "a01a",

      }));
      rows[2].space = "a02ab";
      const record = action => b => calls.push([action, b.id]);
      const props = { rows, size, placement,
        onOpen:record("open"), onLocate:record("locate"), onAdd:record("add"),
        star:record("star"), onFavorite:record("favorite") };
      flushSync(() => root.render(React.createElement(CatalogGrid, props)));
    };
  `;
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    envFile: false,
    build: { write: false, rolldownOptions: { input: "grid-test" } },
    plugins: [
      {
        name: "grid-test",
        resolveId: (id) => (id === "grid-test" ? id : null),
        load: (id) => (id === "grid-test" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", hasTouch: true });
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><main><section class="panel directory" id="app"></section></main>',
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
  await page.waitForFunction(() => !!window.draw);
  for (const width of [320, 375, 390, 430, 768]) {
    await page.setViewportSize({ width, height: 840 });
    for (const size of ["large", "small"]) {
      for (const placement of [false, true]) {
        const result = await page.evaluate(
          ({ size, placement }) => {
            localStorage["cmcomp.lang"] = placement ? "ko" : "zh-CN";
            document.documentElement.dataset.density = placement ? "field" : "";
            draw(size, placement);
            const grid = document.querySelector(".cg-grid");
            const [first, second, double] = grid.children;
            const buttons = Array.from(first.querySelectorAll("button"));
            return {
              paired:
                first.offsetTop === second.offsetTop &&
                second.offsetLeft >= first.offsetLeft + first.offsetWidth - 1,
              double:
                double.offsetWidth >=
                Math.min(grid.clientWidth, size === "small" ? 206 : 268),
              fits:
                grid.scrollWidth <= grid.clientWidth &&
                buttons.every(
                  (b) =>
                    b.scrollWidth <= b.clientWidth &&
                    b.scrollHeight <= b.clientHeight,
                ),
              targets: buttons.every(
                (b) => b.offsetWidth >= 40 && b.offsetHeight >= 40,
              ),
            };
          },
          { size, placement },
        );
        assert.deepEqual(
          result,
          { paired: true, double: true, fits: true, targets: true },
          JSON.stringify({ width, size, placement, result }),
        );
      }
    }
  }
  await page.setViewportSize({ width: 320, height: 840 });
  await page.evaluate(() => draw("large", false));
  for (let index = 0; index < 5; index++) {
    await page.keyboard.press("Tab");
    assert.equal(
      await page.evaluate(() => {
        const style = getComputedStyle(document.activeElement);
        return (
          document.activeElement.matches(".cg-card button:focus-visible") &&
          style.outlineStyle === "solid" &&
          parseFloat(style.outlineOffset) <= -2
        );
      }),
      true,
    );
  }
  const second = page.locator('[data-cut-id="b1"] button');
  for (let index = 0; index < 5; index++) await second.nth(index).tap();
  assert.deepEqual(
    await page.evaluate(() => calls),
    ["open", "star", "favorite", "locate", "add"].map((action) => [
      action,
      "b1",
    ]),
  );
});
