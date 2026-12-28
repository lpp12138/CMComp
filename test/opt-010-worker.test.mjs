import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build } from "vite";

test("large routes use a real worker, discard stale edits and recover offline", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const dir = await mkdtemp(join(tmpdir(), "route-worker-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {flushSync} from "react-dom";
    import {useWalkingRoute} from "/src/useWalkingRoute.js";
    import {emptyRoute, walkingRoute} from "/src/mapScene.js";
    import {desks, stops, toSite, updateCompanyMap} from "/src/venueData.js";
    const root = createRoot(document.body);
    const all = [...desks.values()].filter(d => d.group === "e123");
    const points = new Map([stops.main, stops.mainInfo, ...all].map(p => [p.id,p]));
    const west = Array.from({length:10}, (_,i) => "west" + i);
    west.forEach((id,i) => points.set(id, {id, ...toSite("w34",100+i*110,590)}));
    const settings4F = {...emptyRoute,start:west[0],end:west[9],via:west.slice(1,-1)};
    window.westPlan = (blocked) => {
      updateCompanyMap(blocked ? [{space:"1101",hall:"西3·4",rect:[28,80,30,90]}] : []);
      flushSync(() => root.render(React.createElement(Fixture, {settings:settings4F})));
      return walkingRoute(points,settings4F,true,1).metres;
    };
    function Fixture({settings}) {
      const route = useWalkingRoute(points, settings, true, 1);
      return React.createElement("div", null, route ? [route.order.at(-1).id, route.legs.length, route.metres].join("/") : "pending");
    }
    window.plan = (n, end="main") => flushSync(() => root.render(React.createElement(Fixture, {
      settings:{...emptyRoute,end,via:Array.from({length:n}, (_,i)=>all[i*17].id)}
    })));
    window.plan(40);
  `;
  const { output } = await build({
    envFile: false,
    logLevel: "error",
    cacheDir: join(dir, "cache"),
    build: {
      write: false,
      outDir: join(dir, "out"),
      rolldownOptions: { input: "route-worker", output: { codeSplitting: false } },
    },
    plugins: [{
      name: "route-worker",
      resolveId: id => id === "route-worker" ? id : null,
      load: id => id === "route-worker" ? fixture : null,
    }],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  let workers = 0;
  page.on("worker", () => workers++);
  page.on("pageerror", (error) => t.diagnostic(error.message));
  await page.route("**/*", async (route) => {
    const path = new URL(route.request().url()).pathname.slice(1);
    if (!path) return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><body><script type="module" src="/' + output.find(f=>f.isEntry).fileName + '"></script></body>',
    });
    const file = output.find(f => f.fileName === path);
    if (!file) return route.abort();
    return route.fulfill({ contentType: "text/javascript", body: file.code ?? file.source });
  });
  await page.goto("http://route.invalid/");
  await page.waitForFunction(() => document.body.textContent.startsWith("main/41/"));
  assert.equal(workers, 1);
  const baseline = await page.locator("body").textContent();
  await page.evaluate(() => plan(12, "mainInfo"));
  await page.waitForFunction(() => document.body.textContent.startsWith("mainInfo/13/"));
  assert.equal(workers, 1);
  // Keep the same stops and warm worker while an unselected booth blocks
  // the aisle, disappears on logout, and returns from the local cache.
  const distances = [];
  for (const blocked of [true, false, true]) {
    const metres = await page.evaluate((value) => westPlan(value), blocked);
    await page.waitForFunction(() => document.body.textContent.startsWith("west9/9/"));
    assert.equal(await page.locator("body").textContent(), "west9/9/" + metres);
    distances.push(metres);
  }
  assert.ok(distances[0] > distances[1]);
  assert.equal(distances[0], distances[2]);
  assert.equal(workers, 1);
  assert.equal(await page.evaluate(() => {
    plan(40);
    plan(1, "mainInfo");
    return document.body.textContent;
  }).then(text => text.startsWith("mainInfo/2/")), true);
  await page.evaluate(() => {
    window.Worker = class { constructor() { throw new Error("offline"); } };
    plan(40);
  });
  await page.waitForFunction((expected) => document.body.textContent === expected, baseline);
});
