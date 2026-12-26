import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("typing in the venue search leaves the canvas intact while panning and language changes redraw it", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {flushSync} from "react-dom";
    import Venue from "/src/Venue.jsx";
    import {syncLanguage} from "/src/i18n.js";
    const root = createRoot(document.getElementById("app"));
    const props = {booths: [], purchases: [], event: "C109", scope: "test", day: 1};
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    window.paints = 0;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.closest(".cm-venue")) window.paints++;
      return clear.apply(this, args);
    };
    window.refresh = (patch) => {
      Object.assign(props, patch);
      syncLanguage();
      flushSync(() => root.render(React.createElement(Venue, props)));
    };
    refresh();
  `;
  const { output } = await build({
    define: { "import.meta.env.MODE": JSON.stringify("production") },
    logLevel: "error",
    envFile: false,
    build: {
      write: false,
      rolldownOptions: {
        input: "venue-test",
        output: { codeSplitting: false },
      },
    },
    plugins: [
      {
        name: "venue-test",
        resolveId: (id) => (id === "venue-test" ? id : null),
        load: (id) => (id === "venue-test" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><style>.cm-venue{width:800px;height:500px}</style><div id="app" class="canvas"></div>',
    }),
  );
  await page.goto("http://venue.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  await page.waitForFunction(() => window.paints > 0);
  assert.deepEqual(errors, []);
  const paints = () =>
    page.evaluate(async () => {
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      return window.paints;
    });
  const initial = await paints();
  assert.ok(initial > 0);
  const input = page.locator(".cv-find input");
  for (const value of ["ア", "ア1", "ア16"]) {
    await input.fill(value);
    await paints();
  }
  assert.equal(await input.inputValue(), "ア16");
  assert.equal(await paints(), initial);
  await page.locator(".cm-venue").press("ArrowRight");
  const moved = await paints();
  assert.ok(moved > initial);
  await page.evaluate(() => {
    localStorage["cmcomp.lang"] = "en";
    refresh();
  });
  const translated = await paints();
  assert.ok(translated > moved);
  await page.evaluate(() => refresh());
  assert.equal(await paints(), translated);
  await page.evaluate(() =>
    refresh({
      booths: [
        {
          id: "a",
          day: 1,
          hall: "东7",
          space: "A01a",
          name: "A",
          marked: true,
        },
      ],
    }),
  );
  assert.ok((await paints()) > translated);
  assert.deepEqual(errors, []);

  await t.test("the genre legend keeps its wheel events", async () => {
    await page.evaluate(() => {
      localStorage["cmcomp.layers.v2"] = JSON.stringify({
        preset: "custom",
        layers: { genre: true, scale: true },
      });
      refresh({ key: "focus", booths: [] });
    });
    const map = page.locator(".cm-venue");
    const legend = page.locator(".atlas-genre-key span").first();
    await legend.waitFor();
    const wheel = (target) =>
      target.evaluate((node) =>
        node.dispatchEvent(
          new WheelEvent("wheel", {
            bubbles: true,
            cancelable: true,
            deltaY: -100,
          }),
        ),
      );
    const before = await paints();
    assert.equal(await wheel(legend), true);
    assert.equal(await paints(), before);
    assert.equal(await wheel(map), false);
    assert.ok((await paints()) > before);
    await page.evaluate(() => {
      localStorage.removeItem("cmcomp.layers.v2");
      refresh({ key: "reset" });
    });
    await legend.waitFor({ state: "detached" });
    await paints();
  });

  await t.test("only a focused map consumes arrows", async () => {
    const map = page.locator(".cm-venue");
    await page.evaluate(() => {
      document.activeElement.blur();
      document.body.style.minHeight = "300vh";
      window.scrollTo(0, 0);
    });
    const zoomed = await paints();
    await page.keyboard.press("ArrowDown");
    assert.equal(await paints(), zoomed);
    await page.waitForFunction(() => window.scrollY > 0);
    await page.locator(".cv-groups button").first().press("ArrowRight");
    assert.equal(await paints(), zoomed);
    await page.locator(".cv-find input").press("ArrowLeft");
    assert.equal(await paints(), zoomed);
    await map.press("Shift+ArrowRight");
    assert.ok((await paints()) > zoomed);
    await page.evaluate(() => {
      document.body.style.minHeight = "";
    });
  });

  await t.test("only primary clicks add barriers or place booths", async () => {
    await page.evaluate(() => {
      localStorage["cmcomp.lang"] = "zh-CN";
      window.placements = [];
      refresh({
        booths: [],
        onFavorite: () => {},
        onPlace: (x, y) => window.placements.push([x, y]),
      });
    });
    const map = page.locator(".cm-venue");
    await page.locator(".cv-groups button").nth(1).click();
    await page.getByRole("button", { name: "步行路线" }).click();
    await page.locator("summary").filter({ hasText: "临时封闭" }).click();
    await page.getByText("在图上标记封闭点").click();
    await map.click({ button: "right" });
    assert.equal(await page.locator(".cm-venue.is-placing").count(), 1);
    await map.click();
    assert.equal(await page.getByText("撤销", { exact: true }).count(), 1);
    await page.getByRole("button", { name: "步行路线" }).click();
    await page.evaluate(() => refresh({ placing: true }));
    await map.click({ button: "right" });
    assert.deepEqual(await page.evaluate(() => window.placements), []);
    await map.click();
    assert.equal(await page.evaluate(() => window.placements.length), 1);
    assert.deepEqual(errors, []);
  });

  await t.test("zooming out never magnifies a short fitted map", async () => {
    await page.evaluate(() => {
      localStorage["cmcomp.lang"] = "zh-CN";
      localStorage["cmcomp.layers.v2"] = JSON.stringify({
        preset: "custom",
        layers: { scale: true },
      });
      refresh({ placing: false, key: "short" });
    });
    const map = page.locator(".cm-venue");
    await map.evaluate((el) => (el.style.height = "180px"));
    await paints();
    await page.getByTitle("适应窗口").click();
    const scale = () =>
      page.locator(".atlas-scale").evaluate((el) => el.style.width);
    const fitted = await scale();
    assert.equal(fitted, "26px");
    await map.dispatchEvent("wheel", { deltaY: 100 });
    await paints();
    assert.equal(await scale(), fitted);
    await page.getByTitle("放大").click();
    assert.notEqual(await scale(), fitted);
    await page.getByTitle("缩小").click();
    assert.equal(await scale(), fitted);
    assert.deepEqual(errors, []);
  });
});
