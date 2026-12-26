import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("directory rejects the wrong keyword or day and retries the requested page", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { useFeed } from "/src/WebCatalog.jsx";
    import { Circles } from "/src/Circles.jsx";
    window.calls = [];
    window.writes = [];
    const booths = [{id:1,webId:"correct",name:"correct"}];
    const noop = () => {};
    function App() {
      window.feed = useFeed(true, booths, noop, null, noop);
      return React.createElement(Circles, {
        feed, online:true, booths, items:[], results:feed.rows, filter:{}, change:noop
      });
    }
    createRoot(document.body.appendChild(document.createElement("div"))).render(React.createElement(App));
  `;
  const agent = `
    export async function agentRequest(_, {action, query, day}) {
      if (action !== "search") return {status:"idle"};
      calls.push([query, day]);
      const url = new URL("https://webcatalog.circle.ms/circle/list");
      url.searchParams.set("keyword", window.fault === "keyword" ? "other" : query);
      url.searchParams.set("day", window.fault === "day" ? 1 : day);
      const webId = window.fault ? "wrong" : "correct";
      return {status:"ready",url:url.href,rows:[{webId}],visibleIds:[webId],more:false,message:"已读取 1 个社团"};
    }
  `;
  const { output } = await build({
    configFile: false, envFile: false, logLevel: "error",
    build: { write: false, rolldownOptions: { input: "test-040" } },
    plugins: [{
      name: "test-040",
      resolveId: (id) => id === "test-040" ? id : null,
      load(id) {
        if (id === "test-040") return fixture;
        if (id.endsWith("/src/agent.js")) return agent;
        if (id.endsWith("/src/personal.js"))
          return "export function personalApi(_,method,{rows}) { writes.push(rows[0].webId) }";
        if (id.endsWith("/src/CatalogGrid.jsx")) return "export default () => null";
      },
    }],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => t.diagnostic(e.message));
  await page.route("**/*", (r) => r.fulfill({ contentType:"text/html", body:"<!doctype html><body>" }));
  await page.goto("http://catalog.invalid/");
  await page.addScriptTag({ type: "module", content: output.find((f) => f.isEntry).code });
  await page.waitForFunction(() => window.feed?.message);
  for (const fault of ["keyword", "day"]) {
    await page.evaluate((fault) => {
      window.fault = fault;
      calls.length = writes.length = 0;
      feed.setKeyword(fault);
      return feed.searchDirectory(fault, 2);
    }, fault);
    await page.waitForFunction((q) => feed.applied === q && !feed.busy, fault);
    assert.match(await page.locator(".wc-status").first().innerText(), /官网返回了其他页面/);
    assert.deepEqual(await page.evaluate(() => [writes, feed.rows]), [[], []]);
    await page.evaluate(() => { window.fault = null; });
    await page.getByRole("button", { name: "重试", exact: true }).click();
    await page.waitForFunction(() => calls.length === 2 && !feed.busy);
    assert.deepEqual(await page.evaluate(() => [calls, writes, feed.message, feed.rows[0]?.webId]),
      [[[fault, 2], [fault, 2]], ["correct"], "", "correct"]);
  }
});
