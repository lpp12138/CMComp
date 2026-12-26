import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("directory appends keep existing cards and use the latest booth and actions", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {flushSync} from "react-dom";
    import CatalogGrid from "/src/CatalogGrid.jsx";
    import {syncLanguage} from "/src/i18n.js";
    const root = createRoot(document.getElementById("app"));
    window.calls = [];
    window.draw = (version, count, updated = false, reverse = false) => {
      syncLanguage();
      const rows = Array.from({length: count}, (_, i) => ({
        id: "b" + i, name: "Circle " + i, hall: "西1", day: 1, space: "a01a",
        note: "note" + version, marked: updated && i === 1,
      }));
      if (reverse) rows.reverse();
      const record = action => b => calls.push([action, version, b.id, b.note]);
      const props = { rows, edge: rows.at(-1).id, items: updated ? [{boothId:"b1"}] : [],
        onOpen:record("open"), onLocate:record("locate"), onAdd:record("add"),
        star:record("star"), onFavorite:record("favorite") };
      flushSync(() => root.render(React.createElement(CatalogGrid, props)));
    };
  `;
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    envFile: false,
    build: { write: false, rolldownOptions: { input: "grid-test" } },
    plugins: [
      {
        name: "grid-test",
        resolveId: (id) => (id === "grid-test" ? id : null),
        load: (id) => (id === "grid-test" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", hasTouch: true });
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><div id="app"></div>',
    }),
  );
  await page.goto("http://catalog.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  await page.waitForFunction(() => !!window.draw);
  await page.evaluate(() => {
    draw(1, 40);
    window.firstCard = document.querySelector(".cg-card");
    draw(2, 80);
  });
  assert.equal(
    await page.evaluate(() => firstCard === document.querySelector(".cg-card")),
    true,
  );
  assert.equal(
    await page.locator("[data-feed-edge]").getAttribute("data-cut-id"),
    "b79",
  );
  const card = page.locator('[data-cut-id="b1"]');
  await card.locator(".cg-open").click();
  await page.evaluate(() => draw(3, 80, true));
  assert.equal(
    await card.locator(".cg-mark button").first().getAttribute("aria-pressed"),
    "true",
  );
  assert.equal(await card.locator(".cg-purchased").count(), 1);
  await page.evaluate(() => {
    localStorage["cmcomp.lang"] = "en";
    draw(4, 80, true, true);
  });
  assert.match(await card.locator(".cg-space").textContent(), /Day 1/);
  await card.locator(".cg-locate").click();
  await card.locator(".cg-purchased").click();
  await card.locator(".cg-mark button").first().click();
  await card.locator(".cg-mark button").last().click();
  assert.deepEqual(await page.evaluate(() => calls), [
    ["open", 2, "b1", "note2"],
    ...["locate", "add", "star", "favorite"].map((action) => [
      action,
      4,
      "b1",
      "note4",
    ]),
  ]);
});
