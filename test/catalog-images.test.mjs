import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("directory decodes nearby cuts, keeps reversals and limits speculative transfers", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React, {createElement as h} from "react";
    import {createRoot} from "react-dom/client";
    import CatalogGrid from "/src/CatalogGrid.jsx";
    import {Art} from "/src/Art.jsx";
    const root = createRoot(document.querySelector("main"));
    const decoded = window.decoded = new Set();
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = async function() {
      await decode.call(this);
      decoded.add(this.src);
    };
    const bytes = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="), c=>c.charCodeAt(0));
    const local = window.local = URL.createObjectURL(new Blob([bytes], {type:"image/gif"}));
    window.draw = (mode, saveData = false) => {
      Object.defineProperty(navigator, "connection", {configurable:true, value:{saveData}});
      const rows = Array.from({ length:60 }, (_, id) => ({
        id, name:"Circle "+id, hall:"西1", day:1, space:"a01a",
        thumbnailUrl: mode === "local" && id === 8 ? local : "https://cuts.invalid/"+ mode + "/" + id,
      }));
      if (mode === "double") rows[0].secondThumbnailUrl = "https://cuts.invalid/second";
      if (mode === "reverse") {
        rows.forEach(b => b.thumbnailUrl = "https://cuts.invalid/double/" + b.id);
        rows.reverse();
      }
      document.body.classList.toggle("dense", mode === "dense");
      root.render(mode.startsWith("detail") ?
        h(Art, {releaseDistant:true,b:{...rows[0],secondThumbnailUrl:rows[1].thumbnailUrl}}) :
        h(CatalogGrid,{rows}));
    };
    draw("remote");
  `;
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    envFile: false,
    build: { write: false, rolldownOptions: { input: "catalog-images" } },
    plugins: [
      {
        name: "catalog-images",
        resolveId: (id) => (id === "catalog-images" ? id : null),
        load: (id) => (id === "catalog-images" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 500 } });
  page.setDefaultTimeout(6000);
  const requests = [],
    errors = [];
  const blockVisible = Promise.withResolvers();
  t.after(() => blockVisible.resolve());
  const unblock = Promise.withResolvers();
  t.after(() => unblock.resolve());
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "catalog.invalid")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><style>body{margin:0}.cg-card{display:block;height:100px} .dense .cg-card{height:50px} img{width:50px;height:50px}</style><main></main>",
      });
    requests.push(url.pathname);
    if (
      url.pathname.startsWith("/dense/") &&
      Number(url.pathname.slice(7)) < 10
    )
      await blockVisible.promise;
    if (
      url.pathname.startsWith("/stall/") &&
      Number(url.pathname.slice(7)) >= 5
    )
      await unblock.promise;
    return route.fulfill({
      contentType: "image/gif",
      headers: { "cache-control": "no-store" },
      body: Buffer.from(
        "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
        "base64",
      ),
    });
  });
  await page.goto("http://catalog.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const decoded = (path) =>
    page.waitForFunction(
      (path) => window.decoded?.has("https://cuts.invalid/" + path),
      path,
    );
  const settle = () =>
    page.evaluate(async () => {
      for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
    });
  await decoded("remote/9");
  assert.equal(requests.includes("/remote/10"), false);
  await page.evaluate(() => scrollTo(0, 300));
  await decoded("remote/17");
  assert.equal(requests.includes("/remote/18"), false);
  await page.evaluate(() => scrollTo(0, 800));
  await decoded("remote/22");
  await page.evaluate(() => scrollTo(0, 0));
  await settle();
  assert.equal(requests.filter((x) => x === "/remote/0").length, 1);
  await page.evaluate(() => draw("local"));
  await page.waitForFunction(() => decoded.has(local));
  await page.evaluate(() => draw("save", true));
  await decoded("save/4");
  await settle();
  assert.equal(
    requests.some((x) => x.startsWith("/save/") && Number(x.slice(6)) >= 5),
    false,
  );
  await page.evaluate(() => draw("stall"));
  await page.waitForFunction(
    () =>
      [...document.images].filter((img) => img.src.includes("/stall/"))
        .length >= 8,
  );
  await settle();
  assert.equal(requests.filter((x) => x.startsWith("/stall/")).length, 8);
  unblock.resolve();
  await decoded("stall/9");
  // Fill every slot with visible requests, then make them offscreen but
  // still inside the reversal window. The next viewport must start anyway.
  await page.evaluate(() => draw("dense"));
  await page.waitForFunction(
    () =>
      [...document.images].filter((img) => img.src.includes("/dense/"))
        .length === 8,
  );
  await page.evaluate(() => scrollTo(0, 500));
  await decoded("dense/10");
  blockVisible.resolve();
  await page.evaluate(() => {
    scrollTo(0, 0);
    draw("double");
  });
  await decoded("second");
  await page.evaluate(() => draw("reverse"));
  await decoded("double/59");
  await page.evaluate(() => draw("detail"));
  await decoded("detail/0");
  await decoded("detail/1");
  // WebKit can pause frames independently of document.hidden.
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 1;
    draw("occluded");
  });
  await page.waitForFunction(
    () => [...decoded].some(url => url.endsWith("/occluded/0")),
    undefined,
    { polling: 50, timeout: 4000 },
  );
  assert.deepEqual(errors, []);
});
