import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build } from "vite";

test("Venue isolates day closures and respects reduced motion during cut loading", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const dir = await mkdtemp(join(tmpdir(), "venue-014-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {flushSync} from "react-dom";
    import Venue from "/src/Venue.jsx";
    import {atlasKey, initialLayers} from "/src/mapScene.js";
    import {desks} from "/src/venueData.js";
    const root = createRoot(document.getElementById("app"));
    const event = "C109";
    const {x,y,floor} = [...desks.values()].find(t => !t.cell.corporate && t.floor === 1);
    localStorage[atlasKey(event,1)] = JSON.stringify({x,y,floor,k:150});
    localStorage["cmcomp.layers.v2"] = JSON.stringify({...initialLayers,
      layers: {...initialLayers.layers, thumbnails:true, todo:false}});
    const onViewport = () => new Promise(() => {});
    window.setDay = day => flushSync(() => root.render(React.createElement(Venue,
      {event,day,onViewport,booths:[],purchases:[]})));
    setDay(1);
  `;
  const { output } = await build({
    envFile: false,
    logLevel: "error",
    cacheDir: join(dir, "cache"),
    build: {
      write: false,
      outDir: join(dir, "out"),
      rolldownOptions: {
        input: "venue-014",
        output: { codeSplitting: false },
      },
    },
    plugins: [
      {
        name: "venue-014",
        resolveId: (id) => (id === "venue-014" ? id : null),
        load: (id) => (id === "venue-014" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    reducedMotion: "no-preference",
  });
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error) => t.diagnostic(error.message));
  await page.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><div id="app" class="canvas"></div>',
    }),
  );
  await page.goto("http://venue.invalid/");
  for (const asset of output.filter((f) => f.fileName.endsWith(".css")))
    await page.addStyleTag({ content: asset.source });
  await page.addStyleTag({
    content: ".cv-frame,.cm-venue{position:relative;width:900px;height:550px}",
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  await page.waitForFunction(() => !!window.setDay);
  await t.test(
    "014 independent closure selection after 1 → 2 → 1",
    async () => {
      const closure = page.locator("details > label.check input").first();
      for (const [day, expected] of [
        [1, false],
        [2, false],
        [1, true],
      ]) {
        await page.evaluate((day) => window.setDay(day), day);
        await page.locator(".atlas-menu button").first().press("Enter");
        await page
          .locator("details:has(> label.check) summary")
          .first()
          .press("Enter");
        assert.equal(await closure.isChecked(), expected);
        if (day === 1 && !expected) await closure.press("Space");
      }
      await page.locator(".atlas-menu button").first().press("Enter");
    },
  );
  await t.test(
    "129/150 loading remains visible when motion is disabled",
    async () => {
      const spinner = page.locator(".atlas-load[role=status] .cut-spinner");
      await spinner.waitFor();
      const animation = () =>
        spinner.evaluate((el) => getComputedStyle(el).animationName);
      assert.equal(await animation(), "cut-spin");
      await page.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(await animation(), "none");
      assert.ok((await page.locator(".atlas-load").innerText()).trim());
      assert.ok(await spinner.isVisible());
    },
  );
});
