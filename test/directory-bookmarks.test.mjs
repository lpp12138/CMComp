import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("bookmarks restore local filters, isolate workspaces and handle missing targets and full storage", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {Circles} from "/src/Circles.jsx";
    const booths = Array.from({length:160}, (_,i) => ({
      id:"b"+i, name:"Circle "+i, day:i%2+1, hall:"西1", space:"A"+i
    }));
    function App(){
      const [filter,change] = React.useState({day:1});
      const [scope,swap] = React.useState("one");
      const [removed,remove] = React.useState(null);
      Object.assign(window,{change,swap,remove});
      return React.createElement(Circles, {
        scope,filter,change,feed:{},online:false,onQuery:()=>{},prefs:{},
        results:booths.filter(b=>b.day===filter.day && b.id!==removed),
        booths,items:[],Art:()=>null
      });
    }
    createRoot(document.getElementById("app")).render(React.createElement(App));
  `;
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: "bookmark-fixture" } },
    plugins: [
      {
        name: "bookmark-fixture",
        resolveId: (id) =>
          [
            "bookmark-fixture",
            "virtual:native-session",
            "virtual:mobile-reader",
          ].includes(id)
            ? id
            : null,
        load: (id) =>
          id === "bookmark-fixture"
            ? fixture
            : id.startsWith("virtual:")
              ? "export function runCatalog(){}"
              : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());

  const page = await browser.newPage({
    hasTouch: true,
    locale: "zh-CN",
    viewport: { width: 320, height: 720 },
  });
  page.setDefaultTimeout(4500);
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><div id="app"></div>',
    }),
  );
  await page.goto("http://library.invalid/");
  await page.addStyleTag({
    content: output.find((f) => f.fileName.endsWith(".css")).source,
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const add = page.locator(".db-tools button").first();
  const del = page.locator(".db-tools button").last();
  const arrow = page.locator(".db-arrow");
  const turn = arrow.locator(".lucide-undo-2");
  const straight = arrow.locator(".lucide-arrow-right");
  const saved = () =>
    page.evaluate(() =>
      JSON.parse(localStorage["cmcomp.directory.bookmarks.one.day.1"]),
    );
  await add.waitFor();
  assert.equal(await arrow.count(), 0);
  assert.ok(await del.isDisabled());
  await page.evaluate(() => scrollTo(0, 900));
  await add.tap();
  await straight.waitFor();
  const initial = await saved();
  assert.equal(initial.length, 1);
  const rect = await page
    .locator('[data-cut-id="' + initial[0].id + '"]')
    .first()
    .boundingBox();
  assert.ok(rect.y <= 360 && rect.y + rect.height >= 360, JSON.stringify(rect));
  await arrow.tap();
  assert.deepEqual(await saved(), initial);
  await arrow.press("ArrowUp");
  assert.equal((await saved())[0].line, initial[0].line - 1);
  await page.waitForFunction(
    () => document.querySelector(".db-arrow").getBoundingClientRect().top < 260,
  );
  await arrow.press("ArrowDown");
  assert.deepEqual(await saved(), initial);
  await page.waitForFunction(
    () =>
      document.querySelector(".db-arrow").getBoundingClientRect().top >= 260,
  );
  const client = await page.context().newCDPSession(page);
  async function drag(y) {
    const start = await arrow.boundingBox();
    const touch = (type, y) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: y == null ? [] : [{ x: start.x + 16, y }],
      });
    await touch("touchStart", start.y + 16);
    await touch("touchMove", y);
    await page.locator(".db-guide").waitFor();
    await touch("touchEnd");
    await straight.waitFor();
  }
  await drag(90);
  const moved = await saved();
  assert.equal(moved.length, 1);
  assert.notEqual(moved[0].id, initial[0].id);
  await page.evaluate(() => scrollBy(0, 1500));
  await turn.waitFor();
  await arrow.tap();
  await straight.waitFor();
  assert.ok(await page.evaluate(() => scrollY < 1500));
  await page.evaluate(() => scrollBy(0, 1500));
  await turn.waitFor();
  const before = await page.evaluate(() => scrollY);
  await drag(370);
  assert.equal(await page.evaluate(() => scrollY), before);
  const replaced = await saved();
  assert.equal(replaced.length, 1);
  assert.notEqual(replaced[0].id, moved[0].id);
  await page.evaluate(() => scrollTo(0, 0));
  await turn.waitFor();
  await del.tap();
  await arrow.waitFor({ state: "hidden" });
  assert.deepEqual(await saved(), []);
  assert.equal(await page.locator(".db-panel, dialog[open]").count(), 0);
  await add.click();
  await straight.waitFor();
  await page.locator(".wc-view select").first().selectOption("list");
  await page.evaluate(() => change({ day: 2 }));
  await page.locator('[data-cut-id="b1"]').waitFor();
  assert.equal(await arrow.count(), 0);
  await add.click();
  await straight.waitFor();
  const id = await page.evaluate(
    () =>
      JSON.parse(localStorage["cmcomp.directory.bookmarks.one.day.2"])[0].id,
  );
  await page.evaluate(() => change({ day: 1 }));
  await page.locator('[data-cut-id="b0"] .dir-main').waitFor();
  await arrow.waitFor();
  await del.click();
  await page.evaluate(() => change({ day: 2 }));
  await arrow.waitFor();
  await page.evaluate(() => swap("two"));
  await arrow.waitFor({ state: "hidden" });
  await page.evaluate((id) => {
    swap("one");
    remove(id);
  }, id);
  await turn.waitFor();
  await arrow.click();
  await page.getByText(/当前列表尚未加载到书签位置/).waitFor();
  // Older releases mixed dates under a single key. A deletion in the
  // migrated list must never restore an older entry or erase another day.
  await page.evaluate(() => {
    const legacy = [0, 1, 2].map((day) => ({
      id: "b" + day,
      day,
      name: "Private circle",
      query: "",
      filter: { day },
      key: JSON.stringify(["legacy", "b" + day]),
      location: "A32",
    }));
    localStorage.setItem(
      "cmcomp.directory.bookmarks.old",
      JSON.stringify(legacy),
    );
    swap("old");
  });
  await turn.waitFor();
  assert.doesNotMatch(await arrow.getAttribute("aria-label"), /Private|A32/);
  await del.click();
  await arrow.waitFor({ state: "hidden" });
  await page.evaluate(() => change({ day: 1 }));
  await arrow.waitFor();
  await page.evaluate(() => change({ day: 2 }));
  await arrow.waitFor({ state: "hidden" });
  await page.evaluate(() => swap("one"));
  await turn.waitFor();
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await add.click();
  await page.getByText(/无法保存书签/).waitFor();
  await turn.waitFor();
});
