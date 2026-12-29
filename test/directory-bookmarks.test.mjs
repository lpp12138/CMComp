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
      id:"b"+i, webId:i===4 ? 104 : undefined, name:"Circle "+i, day:i%2+1, hall:"西1", space:"A"+i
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
  async function load(search = "") {
    await page.goto("http://library.invalid/" + search);
    await page.addStyleTag({
      content: output.find((f) => f.fileName.endsWith(".css")).source,
    });
    await page.addScriptTag({
      type: "module",
      content: output.find((f) => f.isEntry).code,
    });
  }
  await load();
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
  // With no active bookmark, scroll anchoring needs only a binary search.
  const reads = await page.evaluate(async () => {
    const measure = Element.prototype.getBoundingClientRect;
    let count = 0;
    Element.prototype.getBoundingClientRect = function () {
      if (this.classList.contains("cg-booth")) count++;
      return measure.call(this);
    };
    try {
      scrollTo(0, 900);
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      return count;
    } finally {
      Element.prototype.getBoundingClientRect = measure;
    }
  });
  assert.ok(reads < 40, "card measurements without bookmark: " + reads);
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
  // Move offscreen before reloading so restored progress also starts at the top.
  await page.evaluate(() => scrollTo(0, 0));
  await turn.waitFor();
  await load();
  await arrow.waitFor();
  await page.evaluate(() => scrollTo(0, 0));
  await turn.waitFor();
  assert.deepEqual(await saved(), replaced);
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

  // Recreate the page on each load, retaining only browser storage.
  const legacyKey = "cmcomp.directory.bookmarks.one";
  const dayKey = legacyKey + ".day.1";
  const { context, day, filter, query } = initial[0];
  const legacy = (id) => ({
    id,
    day,
    filter,
    query,
    key: JSON.stringify([context, id]),
  });
  const original = JSON.stringify([legacy("b0"), legacy("b2")]);
  await page.evaluate(
    ([key, data]) => {
      delete localStorage[key + ".day.1"];
      localStorage[key] = data;
    },
    [legacyKey, original],
  );
  await load("?event=C110");
  await add.waitFor();
  assert.ok(await del.isDisabled());
  await page.evaluate(() => scrollTo(0, 900));
  await add.click();
  await straight.waitFor();
  const otherEventKey = legacyKey + ".C110.day.1";
  const otherEvent = await page.evaluate((k) => localStorage[k], otherEventKey);
  assert.ok(otherEvent);
  await load();
  await straight.waitFor();
  await del.click();
  assert.deepEqual(
    (await saved()).map((m) => m.id),
    ["b2"],
  );
  await load();
  await straight.waitFor();
  await del.click();
  await load();
  await add.waitFor();
  assert.ok(await del.isDisabled());
  assert.deepEqual(await saved(), []);
  assert.equal(
    await page.evaluate((k) => localStorage[k], legacyKey),
    original,
  );

  assert.equal(
    await page.evaluate((k) => localStorage[k], otherEventKey),
    otherEvent,
  );

  const mixed = [
    legacy("b0"),
    { webId: 104, day, filter, query, context, part: 0 },
    initial[0],
    {
      ...legacy("b0"),
      query: "other",
      filter: { day, query: "other" },
      key: JSON.stringify(["other context", "b0"]),
    },
  ];
  await page.evaluate(
    ([key, data]) => {
      localStorage[key] = JSON.stringify(data);
    },
    [dayKey, mixed],
  );
  await load();
  await straight.waitFor();
  // Aim at the second card regardless of the height of the filter toolbar.
  await page.evaluate(() => scrollBy(0, 100));
  const second = page.locator('[data-cut-id="b2"]').first();
  await page.waitForFunction(() => document.querySelector(".db-arrow").getBoundingClientRect().top < 480);
  await drag((await second.boundingBox()).y + 65);
  await page.locator(".db-guide").waitFor({ state: "hidden" });
  const afterMove = await saved();
  assert.notEqual(afterMove[0].id, "b0");
  assert.equal(afterMove.length, 4);
  await load();
  await straight.waitFor();
  assert.equal((await saved())[0].id, "b2");
  await del.click();
  assert.equal((await saved())[0].webId, "104");
  await load();
  await turn.waitFor();
  await arrow.click();
  await straight.waitFor();
  await del.click();
  assert.deepEqual(await saved(), afterMove.slice(2));
  assert.equal((await saved())[1].query, "other");
  const beforeFailure = await page.evaluate((k) => localStorage[k], dayKey);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await del.click();
  await page.getByText(/无法保存书签/).waitFor();
  assert.equal(
    await page.evaluate((k) => localStorage[k], dayKey),
    beforeFailure,
  );
  assert.equal(
    await page.evaluate((k) => localStorage[k], legacyKey),
    original,
  );
});
