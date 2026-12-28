import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("settings & venue share map layers and preserve routes per day, event and team", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const entry = "map-settings-test";
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {flushSync} from "react-dom";
    import {MapSettings} from "/src/MapSettings.jsx";
    import Venue from "/src/Venue.jsx";
    import {atlasKey} from "/src/mapScene.js";
    import "/src/style.css";
    import "/src/settings.css";
    const root = createRoot(document.querySelector("main"));
    const key = atlasKey("C109", 1) + ".walk";
    localStorage[key] = JSON.stringify({mode:"accessible",start:"main",end:"east",via:["gate"],avoid:["w12"]});
    window.route = () => JSON.parse(localStorage[key]);
    const booths=[{id:"circle",day:1,name:"Sample Circle",hall:"东7",space:"K36a"}];
    window.openSettings = (day=1, id=null, event="C109") => flushSync(() =>
      root.render(React.createElement(MapSettings, {
        t:{id, event, booths}, day, local:!id, onMap:() => window.opened = day,
      })));
    window.showMap = () => flushSync(() =>
      root.render(React.createElement(Venue,{event:"C109",day:1,booths,purchases:[]})));
    openSettings();
  `;
  const { output } = await build({
    envFile: false,
    logLevel: "error",
    build: {
      write: false,
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
    plugins: [
      {
        name: entry,
        resolveId: (id) => (id === entry ? id : null),
        load: (id) => (id === entry ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 320, height: 640 },
  });
  page.setDefaultTimeout(4000);
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><main class="settings-content"></main>',
    }),
  );
  await page.goto("http://map.invalid/");
  for (const asset of output.filter((file) => file.fileName.endsWith(".css")))
    await page.addStyleTag({ content: asset.source });
  await page.addScriptTag({
    type: "module",
    content: output.find((file) => file.isEntry).code,
  });
  const mode = page.locator(".atlas-strategy select");
  const accessible = page.locator('[name="accessible"]');
  const radius = page.locator(".map-density select");
  const baseMap = page.getByText("本地底图");
  assert.ok(await accessible.isChecked());
  const end = page.getByRole("searchbox", { name: "终点" });
  const start = page.getByRole("searchbox", { name: "起点" });
  await page.getByText(/放大地图可查看摊位缩略图/).waitFor();
  await page.getByLabel("企业摊", { exact: true }).uncheck();
  await page.getByText(/请同时开启「企业摊」/).waitFor();
  await page.getByLabel("步行路线", { exact: true }).check();
  await page.getByText(/请先在地图「路线」/).waitFor();
  await baseMap.click();
  assert.equal(await page.evaluate(() => window.opened), 1);
  await mode.selectOption("priority");
  await radius.selectOption("2");
  await page.locator(".atlas-panel fieldset input").last().click();
  await page.locator(".atlas-presets button").first().click();
  await page.locator(".atlas-presets button").last().click();
  assert.ok(
    await page.evaluate(() =>
      [...document.querySelectorAll(".map-settings")].every(
        (p) => p.scrollWidth <= p.clientWidth,
      ),
    ),
  );
  for (const args of [[2], [1, "team"], [1, null, "C110"]]) {
    await page.evaluate((args) => openSettings(...args), args);
    assert.equal(await mode.inputValue(), "short");
    assert.equal(await end.inputValue(), "");
    if (args[2]) await page.getByText(/仅有场馆示意图/).waitFor();
    assert.ok(!(await accessible.isChecked()));
    assert.equal(await baseMap.count(), args[1] ? 0 : 1);
    await mode.selectOption("manual");
  }
  const route = await page.evaluate(() => window.route());
  assert.equal(route.mode, "priority");
  assert.equal(route.accessible, true);
  assert.deepEqual(route.via, ["gate"]);
  assert.deepEqual(route.avoid, ["w12"]);
  assert.equal(route.end, "east");
  await page.evaluate(() => openSettings());
  await end.fill("sample");
  await end.press("Enter");
  assert.equal((await page.evaluate(() => window.route())).end, "b:circle");
  assert.ok(
    await end.inputValue().then((value) => value.includes("Sample Circle")),
  );
  await end.fill("a12");
  await end.press("Enter");
  assert.equal((await page.evaluate(() => window.route())).end, "t:a12");
  await end.fill("Ａ１２");
  await end.press("Enter");
  assert.equal((await page.evaluate(() => window.route())).end, "t:A12");
  await page.getByTitle("交换起终点").click();
  assert.match(await start.inputValue(), /东7 A12/);
  assert.match(await end.inputValue(), /入口大厅/);
  assert.deepEqual((await page.evaluate(() => window.route())).avoid, ["w12"]);
  await page.setViewportSize({ width: 900, height: 650 });
  await page.addStyleTag({
    content: ".cv-frame,.cm-venue{position:relative;width:900px;height:550px}",
  });
  await page.evaluate(() => showMap());
  await page.locator(".atlas-menu button").first().press("Enter");
  assert.match(await start.inputValue(), /东7 A12/);
  assert.match(await end.inputValue(), /入口大厅/);
  await page.getByRole("button", { name: "在地图查看" }).waitFor();
  await start.fill("K36a");
  await start.press("Enter");
  assert.equal((await page.evaluate(() => window.route())).start, "b:circle");
  await start.fill("K35a");
  await start.press("Enter");
  assert.equal((await page.evaluate(() => window.route())).start, "t:K35");
  assert.equal(await mode.inputValue(), "priority");
  assert.ok(await accessible.isChecked());
  await page.locator(".atlas-menu button").last().press("Enter");
  assert.equal(await radius.inputValue(), "2");
  assert.equal(
    await page
      .locator(".atlas-presets button")
      .last()
      .getAttribute("aria-pressed"),
    "true",
  );
  await radius.selectOption("1");
  await page.evaluate(() => openSettings());
  assert.match(await start.inputValue(), /东7 K35/);
  assert.equal(await radius.inputValue(), "1");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("Storage full");
    };
  });
  await mode.selectOption("manual");
  assert.equal(await mode.inputValue(), "priority");
  await page.locator(".atlas-walk [role=alert]").waitFor();
  await radius.selectOption("2");
  await page.locator(".map-settings:not(.atlas-walk) [role=alert]").waitFor();
  assert.equal(
    await page.evaluate(
      () => JSON.parse(localStorage["cmcomp.layers.v2"]).radius,
    ),
    1,
  );
});
