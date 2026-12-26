import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("live directory fills a gap before offline browsing skips an empty page", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Chromium unavailable");

  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {useFeed} from "/src/WebCatalog.jsx";
    const url = "https://webcatalog.circle.ms/circle/list?day=1&view=web";
    localStorage["cmcomp.directoryOrders"] = JSON.stringify([
      {url, ids:[..."abcdefgh"], ends:[2,4,6,8], pageSize:2}
    ]);
    window.calls = [];
    window.saved = [..."hgdba"].map(webId => ({webId}));
    function App() {
      const [online, setOnline] = React.useState(true);
      const [booths, setBooths] = React.useState(saved);
      window.goOffline = () => setOnline(false);
      window.feed = useFeed(online, booths, () => setBooths(saved), null, () => {});
      window.online = online;
      return null;
    }
    createRoot(document.getElementById("app")).render(React.createElement(App));
  `;
  const agent = `
    export async function agentRequest(_, {action, directoryUrl, offset}) {
      calls.push([action, offset]);
      if (action === "watch") return {status:"idle"};
      const next = action === "next";
      return {
        url:directoryUrl, status:"ready", atStart:!next, more:true, pageSize:2,
        visibleIds:next ? ["c","d"] : ["a","b"], rows:next ? [{webId:"c"}] : []
      };
    }
  `;
  const entry = "directory-gap";
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: entry } },
    plugins: [
      {
        name: entry,
        resolveId: (id) => (id === entry ? id : null),
        load(id) {
          if (id === entry) return fixture;
          if (id.endsWith("/src/agent.js")) return agent;
          if (id.endsWith("/src/personal.js"))
            return "export function personalApi(_, method, {rows}) { window.saved = [...saved, ...rows] }";
        },
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route("**/*", (r) =>
    r.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await page.goto("http://directory.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  await page.waitForFunction(() => window.feed && !feed.preview && !feed.busy);
  const snapshot = () =>
    page.evaluate(() => [
      feed.rows.map((row) => row.webId).join(""),
      feed.cachedNext,
      feed.hasMoreCached(),
      calls.filter(([action]) => action === "next"),
    ]);
  assert.deepEqual(await snapshot(), ["ab", false, true, []]);
  await page.evaluate(() => feed.next());
  await page.waitForFunction(() => feed.rows.length === 4 && !feed.busy);
  assert.deepEqual(await snapshot(), ["abcd", false, true, [["next", 2]]]);
  await page.evaluate(() => goOffline());
  await page.waitForFunction(() => !window.online);
  assert.equal(await page.evaluate(() => feed.revealMoreCached()), true);
  await page.waitForFunction(() => feed.rows.length === 6);
  assert.deepEqual(await snapshot(), ["abcdgh", false, false, [["next", 2]]]);
  assert.equal(await page.evaluate(() => feed.revealMoreCached()), false);
});
