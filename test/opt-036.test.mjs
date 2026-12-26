import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("keyboard scrolling supersedes pending directory restoration", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const entry = "directory-keyboard";
  const fixture = `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { useDirectoryPosition } from "/src/Circles.jsx";
    localStorage["cmcomp.directory.positions"] = JSON.stringify([
      { key:"fixture", id:"12", count:40, offset:0 }
    ]);
    const rows = Array.from({ length:32 }, (_, i) => ({ id:String(i) }));
    function Directory() {
      const [items, setItems] = React.useState([]);
      const { root } = useDirectoryPosition("fixture", items, false, {});
      React.useLayoutEffect(() => {
        window.loadRows = () => setItems(rows);
        if (items.length) requestAnimationFrame(() => {
          if (window.interrupt) {
            document.body.dispatchEvent(new KeyboardEvent("keydown", { key:"Home", bubbles:true }));
            window.scrollTo(0, 0);
          }
          requestAnimationFrame(() => requestAnimationFrame(() => window.done = true));
        });
      }, [items]);
      return React.createElement("div", { ref:root }, items.map(({id}) =>
        React.createElement("div", { key:id, className:"cg-booth", "data-cut-id":id, style:{ height:100 } }, id)));
    }
    createRoot(document.getElementById("app")).render(React.createElement(Directory));
  `;
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: entry } },
    plugins: [{
      name: entry,
      resolveId: (id) => id === entry || id.startsWith("virtual:") ? id : null,
      load: (id) => id === entry ? fixture :
        id.startsWith("virtual:") ? "export function runCatalog(){}" : null,
      transform: (code, id) => id.endsWith("/src/Circles.jsx")
        ? code + "\nexport { useDirectoryPosition };" : null,
    }],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route("**/*", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><body style="margin:0"><input><div id="app"></div>',
  }));
  const positions = {};
  for (const key of ["Home", "End", "PageUp", "PageDown", "ArrowUp", "ArrowDown", "input", "align"]) {
    await page.goto("http://keyboard.invalid/" + key);
    await page.addScriptTag({ type: "module", content: output.find((f) => f.isEntry).code });
    await page.waitForFunction(() => !!window.loadRows);
    if (key === "align") await page.evaluate(() => window.interrupt = true);
    else if (key === "input") await page.locator("input").press("Home");
    else await page.keyboard.press(key);
    await page.evaluate(() => window.loadRows());
    await page.waitForFunction(() => window.done);
    positions[key] = await page.evaluate(() => scrollY);
  }
  assert.ok(positions.input > 1000, "text editing preserves restoration");
  delete positions.input;
  assert.deepEqual(positions, {
    Home: 0, End: 0, PageUp: 0, PageDown: 0, ArrowUp: 0, ArrowDown: 0, align: 0,
  });
});
