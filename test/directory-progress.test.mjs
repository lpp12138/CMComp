import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("directory restores the same visible circle across navigation and cold cached starts", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {flushSync} from "react-dom";
    import {Circles} from "/src/Circles.jsx";
    const root = createRoot(document.getElementById("app"));
    window.draw = ({start=0, end=110, scope="home", filter={}, online=false, cached=false, day=1, keyword=""}={}) => {
      const rows = Array.from({length:end-start}, (_, i) => ({
        id:"b"+(start+i), webId:String(start+i+1000), name:"Circle "+(start+i), day, hall:"西1", space:"a01a"
      }));
      const feed = { keyword, day, applied:keyword, url:"https://example.invalid", pageSize:cached || online ? 30 : 0,
        cachedNext:false, hasMoreCached:()=>cached && end===30,
        revealMoreCached:()=>window.moreCached=true, revealCached:id => window.revealed=id,
        next:()=>window.unwanted=true };
      const props = {scope, filter, feed, online, cachedDirectory:cached,
        change:value=>window.restored=value, results:rows, booths:rows, items:[], Art:()=>null};
      flushSync(()=>root.render(React.createElement(Circles,props)));
    };
    window.leave = () => { scrollTo(0,0); flushSync(()=>root.render(null)) };
    window.first = () => {
      const el = [...document.querySelectorAll('article[data-cut-id]')].find(e=>e.getBoundingClientRect().bottom>0);
      return [el.dataset.cutId,Math.round(el.getBoundingClientRect().top)];
    };
  `;
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    envFile: false,
    build: { write: false, rolldownOptions: { input: "progress-test" } },
    plugins: [
      {
        name: "progress-test",
        resolveId: (id) =>
          [
            "progress-test",
            "virtual:native-session",
            "virtual:mobile-reader",
          ].includes(id)
            ? id
            : null,
        load: (id) =>
          id === "progress-test"
            ? fixture
            : id.startsWith("virtual:")
              ? "export function runCatalog(){}"
              : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({
    viewport: { width: 390, height: 700 },
  });
  await context.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><div id="app"></div>',
    }),
  );
  async function open(mode = "list") {
    const page = await context.newPage();
    await page.goto("http://directory.invalid/");
    await page.evaluate((mode) => (localStorage["cmcomp.cards"] = mode), mode);
    for (const asset of output.filter((f) => f.fileName.endsWith(".css")))
      await page.addStyleTag({ content: asset.source });
    await page.addScriptTag({
      type: "module",
      content: output.find((f) => f.isEntry).code,
    });
    await page.waitForFunction(() => !!window.draw);
    return page;
  }
  const settle = (page) =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
        ),
    );
  const scroll = async (page) => {
    await page.evaluate(() => {
      document.querySelector('[data-cut-id="b58"]').scrollIntoView();
      scrollBy(0, 23);
    });
    await settle(page);
    return page.evaluate(() => first());
  };
  const page = await open();
  await page.evaluate(() => draw({ filter: { marked: true } }));
  await page.locator(".wc-end button").click();
  const expected = await scroll(page);
  await page.evaluate(() => {
    leave();
    draw({ start: -7, filter: { marked: true } });
  });
  await settle(page);
  assert.deepEqual(await page.evaluate(() => first()), expected);
  // The reader can momentarily return no rows. A scroll event caused by
  // the document shrinking must not overwrite the last real viewport.
  for (const leaveWhileEmpty of [false, true]) {
    await page.evaluate(() => {
      dispatchEvent(new Event("pagehide"));
      draw({ end: 0, filter: { marked: true } });
    });
    await settle(page);
    await page.evaluate((navigate) => {
      if (navigate) leave();
      draw({ start: -7, filter: { marked: true } });
    }, leaveWhileEmpty);
    await settle(page);
    assert.deepEqual(await page.evaluate(() => first()), expected);
  }
  // Switch away before the debounced position write, with storage full.
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    window.resumeStorage = () => {
      Storage.prototype.setItem = write;
    };
    Storage.prototype.setItem = function (key, value) {
      if (key === "cmcomp.directory.positions") throw new Error("quota");
      return write.call(this, key, value);
    };
    draw({ filter: { day: 2 } });
  });
  await settle(page);
  await page.locator(".wc-end button").click();
  const dayTwo = await scroll(page);
  await page.evaluate(() => {
    draw({ filter: { day: 1 } });
    draw({ filter: { day: 2 } });
  });
  await settle(page);
  assert.deepEqual(await page.evaluate(() => first()), dayTwo);
  await page.evaluate(() => draw({ filter: { marked: true } }));
  await settle(page);
  await page.evaluate(() => leave());
  // Another tab has advanced in its own workspace during the outage.
  const sibling = await open();
  await sibling.evaluate(() => draw({ scope: "parallel" }));
  await sibling.locator(".wc-end button").click();
  const other = await scroll(sibling);
  await sibling.evaluate(() => leave());
  await sibling.close();
  await page.evaluate(() => {
    resumeStorage();
    draw({ filter: { marked: true } });
  });
  await settle(page);
  await page.evaluate(() => leave());
  await page.close();
  const cold = await open();
  await cold.evaluate(() => draw({ end: 0 }));
  assert.deepEqual(await cold.evaluate(() => window.restored), {
    marked: true,
  });
  await cold.evaluate(() => draw({ filter: restored, start: -4 }));
  await settle(cold);
  assert.deepEqual(await cold.evaluate(() => first()), expected);
  await cold.evaluate(() => draw({ scope: "parallel" }));
  await settle(cold);
  assert.deepEqual(await cold.evaluate(() => first()), other);
  await cold.evaluate(() => draw({ filter: { day: 2 } }));
  await settle(cold);
  assert.deepEqual(await cold.evaluate(() => first()), dayTwo);
  for (const opts of [
    { filter: { day: 1 } },
    { filter: { query: "other" } },
    { filter: { marked: true }, scope: "elsewhere" },
  ]) {
    await cold.evaluate((opts) => draw(opts), opts);
    await settle(cold);
    assert.equal(await cold.evaluate(() => scrollY), 0);
  }
  // A desktop header covers the top of the page. Keep the same row at
  // the same distance from the visible edge when returning on mobile.
  const rotating = await open();
  await rotating.evaluate(() => {
    const header = document.createElement("header");
    header.className = "directory-header";
    header.style.cssText = "position:sticky;top:0;height:75px;z-index:9";
    document.body.prepend(header);
    draw({ scope: "rotate" });
  });
  await rotating.locator(".wc-end button").click();
  await rotating.evaluate(() => {
    const card = document.querySelector('[data-cut-id="b58"]');
    scrollBy(0, card.getBoundingClientRect().top - 52);
  });
  await settle(rotating);
  await rotating.evaluate(() => {
    leave();
    document.querySelector("header").remove();
    draw({ scope: "rotate" });
  });
  await settle(rotating);
  assert.deepEqual(await rotating.evaluate(() => first()), ["b58", -23]);
  await rotating.close();
  // A late pagehide from an idle tab must not rewind a newer scroll.
  const older = await open();
  await older.evaluate(() => draw({ scope: "same" }));
  await older.locator(".wc-end button").click();
  await scroll(older);
  await older.evaluate(() => dispatchEvent(new Event("pagehide")));
  const newer = await open();
  await newer.evaluate(() => draw({ scope: "same" }));
  await settle(newer);
  await newer.evaluate(() => {
    document.querySelector('[data-cut-id="b30"]').scrollIntoView();
    scrollBy(0, 14);
  });
  await settle(newer);
  const latest = await newer.evaluate(() => first());
  await newer.evaluate(() => leave());
  await older.evaluate(() => dispatchEvent(new Event("pagehide")));
  await newer.evaluate(() => draw({ scope: "same" }));
  await settle(newer);
  assert.deepEqual(await newer.evaluate(() => first()), latest);
  await older.close();
  await newer.close();
  const sparse = await open();
  await sparse.evaluate(() => draw({ scope: "sparse", cached: true, end: 30 }));
  await sparse.locator(".wc-end button").click({ timeout: 3000 });
  assert.equal(await sparse.evaluate(() => window.moreCached), true);
  assert.equal(await sparse.evaluate(() => window.unwanted), undefined);
  await sparse.close();
  const grid = await open("large");
  await grid.evaluate(() => draw({ online: true }));
  const anchor = await scroll(grid);
  await grid.evaluate(() => {
    dispatchEvent(new Event("pagehide"));
  });
  const restarted = await open("large");
  await restarted.evaluate(() => draw({ end: 0 }));
  assert.equal(await restarted.evaluate(() => window.restored.day), 1);
  await restarted.evaluate(() =>
    draw({ cached: true, end: 30, filter: restored }),
  );
  assert.equal(
    await restarted.evaluate(() => window.revealed),
    String(1000 + Number(anchor[0].slice(1))),
  );
  await restarted.evaluate(() =>
    draw({ cached: true, start: -4, filter: restored }),
  );
  await settle(restarted);
  assert.deepEqual(await restarted.evaluate(() => first()), anchor);
  assert.equal(await restarted.evaluate(() => window.unwanted), undefined);
  await restarted.evaluate(() => {
    leave();
    draw({ cached: true, end: 30, filter: restored });
  });
  await restarted.evaluate(() => scrollTo(0, 380));
  await settle(restarted);
  await restarted.evaluate(() => draw({ cached: true, filter: restored }));
  await settle(restarted);
  assert.equal(await restarted.evaluate(() => scrollY), 380);
  await restarted.evaluate(() => draw({ online: true, day: 2 }));
  await settle(restarted);
  assert.equal(await restarted.evaluate(() => scrollY), 0);
});
