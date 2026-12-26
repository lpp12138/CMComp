import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("directory polling sleeps while hidden and refreshes on return", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {useFeed} from "/src/WebCatalog.jsx";

    const timers = new Map();
    const {setInterval,clearInterval} = window;
    window.setInterval = (fn, ms, ...args) => {
      if (ms !== 3500) return setInterval(fn, ms, ...args);
      const id = Symbol();
      timers.set(id, fn);
      return id;
    };
    window.clearInterval = id => {
      if (!timers.delete(id)) clearInterval(id);
    };
    window.watches = 0;
    window.snapshot = () => [timers.size, window.watches];
    window.tick = () => [...timers.values()].forEach(fn => fn());
    window.visibility = hidden => {
      Object.defineProperty(document, "hidden", {configurable:true, value:hidden});
      document.dispatchEvent(new Event("visibilitychange"));
    };
    const booths = [];
    function App(){
      useFeed(true, booths, () => {}, null, () => {});
      React.useEffect(() => { window.ready = true; }, []);
      return null;
    }
    const root = createRoot(document.getElementById("app"));
    window.dispose = () => root.unmount();
    window.visibility(Boolean(location.hash));
    root.render(React.createElement(App));
  `;
  const entry = "directory-polling-197";
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: entry } },
    plugins: [{
      name: entry,
      resolveId: id => id === entry ? id : null,
      load: id => id === entry ? fixture :
        id.endsWith("/src/agent.js") ? `
          export async function agentRequest(_, {action}) {
            if (action === "watch") window.watches++;
            return {status:"idle"};
          }
        ` : id.endsWith("/src/personal.js") ?
          "export function personalApi(){throw Error('unexpected write')}" : null,
    }],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const hidden of [false, true]) {
    const page = await browser.newPage();
    await page.route("**/*", route => route.fulfill({
      contentType: "text/html", body: '<!doctype html><div id="app"></div>',
    }));
    await page.goto("http://polling.invalid/" + (hidden ? "#hidden" : ""));
    await page.addScriptTag({ type: "module", content: output.find(f => f.isEntry).code });
    await page.waitForFunction(() => window.ready);
    const snapshot = () => page.evaluate(() => window.snapshot());
    assert.deepEqual(await snapshot(), [hidden ? 0 : 1, 0]);
    await page.evaluate(() => window.visibility(true));
    assert.deepEqual(await snapshot(), [0, 0]);
    for (let cycle = 0; cycle < 3; cycle++) {
      await page.evaluate(() => window.visibility(false));
      assert.deepEqual(await snapshot(), [1, cycle * 2 + 1]);
      await page.evaluate(() => window.tick());
      assert.deepEqual(await snapshot(), [1, cycle * 2 + 2]);
      await page.evaluate(() => window.visibility(true));
      assert.deepEqual(await snapshot(), [0, cycle * 2 + 2]);
    }
    await page.evaluate(() => window.visibility(false));
    await page.evaluate(() => {
      window.dispose();
      window.visibility(true);
      window.visibility(false);
      window.dispatchEvent(new Event("focus"));
    });
    assert.deepEqual(await snapshot(), [0, 7]);
    await page.close();
  }
});
