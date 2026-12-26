import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("offline directory crosses sparse and empty pages in official order", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {Circles} from "/src/Circles.jsx";
    import {useFeed} from "/src/WebCatalog.jsx";
    const url = "https://webcatalog.circle.ms/circle/list?day=1&view=web";
    const order = {url, ids:[..."abcdefghij"], ends:[2,4,6,8,10], pageSize:2};
    localStorage["cmcomp.directoryOrders"] = JSON.stringify([order]);
    localStorage["cmcomp.cards"] = "list";
    const booths = [...(location.hash ? "zhgd" : "zhgdba")].map(webId =>
      ({webId, id:webId, name:"Circle " + webId, day:1, hall:"西1", space:"a01a"}));
    function App(){
      const feed = window.feed = useFeed(false, booths, () => {}, null, () => {});
      return React.createElement(Circles, {
        scope:"sparse", filter:{day:1}, change:()=>{}, feed, online:false,
        cachedDirectory:true, results:feed.rows, booths, items:[], Art:()=>null
      });
    }
    createRoot(document.getElementById("app")).render(React.createElement(App));
  `;
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: "sparse-directory" } },
    plugins: [{
      name: "sparse-directory",
      resolveId: (id) => ["sparse-directory", "virtual:native-session", "virtual:mobile-reader"].includes(id) ? id : null,
      load: (id) => id === "sparse-directory" ? fixture :
        id.startsWith("virtual:") ? "export function runCatalog(){}" : null,
    }],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const firstMissing of [false, true]) {
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    const requests = [];
    await page.route("**/*", (route) => {
      requests.push(route.request().url());
      return route.fulfill({ contentType:"text/html", body:'<!doctype html><div id="app"></div>' });
    });
    await page.goto("http://catalog.invalid/" + (firstMissing ? "#empty" : ""));
    await page.addScriptTag({ type:"module", content:output.find((f) => f.isEntry).code });
    const button = page.locator(".wc-end button");
    await button.waitFor();
    assert.equal(await page.locator(".directory .empty").count(), 0);
    const snapshot = () => page.evaluate(() => [
      feed.rows.map((row) => row.webId).join(""), feed.cachedNext, feed.more, feed.hasMoreCached()
    ]);
    const first = firstMissing ? "" : "ab";
    assert.deepEqual(await snapshot(), [first, false, false, true]);
    await button.click();
    await page.waitForFunction(() => feed.rows.at(-1)?.webId === "d");
    assert.deepEqual(await snapshot(), [first + "d", false, false, true]);
    await button.click();
    await button.waitFor({ state:"detached" });
    assert.deepEqual(await snapshot(), [first + "dgh", false, false, false]);
    assert.deepEqual(requests, ["http://catalog.invalid/"]);
    await page.close();
  }
});
