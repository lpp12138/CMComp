import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("grid and detail cuts show bounded progress and recover after a failed URL", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React, {createElement as h} from "react";
    import {createRoot} from "react-dom/client";
    import {flushSync} from "react-dom";
    import "/src/style.css";
    import "/src/circles.css";
    import CatalogGrid from "/src/CatalogGrid.jsx";
    import {Art} from "/src/Art.jsx";
    import {setCutState} from "/src/cutState.js";
    import {syncLanguage} from "/src/i18n.js";
    const root = createRoot(document.getElementById("app"));
    window.draw = (thumbnailUrl, space = "ア01a") => {
      syncLanguage();
      const b = {id:"b", name:"Circle", hall:"西1", day:1, space, thumbnailUrl};
      flushSync(() => root.render(h(React.Fragment, null,
        h(CatalogGrid, {rows:[b], size:"small"}),
        h("article", {className:"dir-row cg-booth", "data-cut-id":"b"},
          h("button", {className:"dir-main flat"}, h(Art, {b}))))));
    };
    window.statusForBoth = state => document.querySelectorAll("[data-cut-id]")
      .forEach(el => setCutState(el, state));
    draw();
  `;
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    envFile: false,
    build: { write: false, rolldownOptions: { input: "cut-feedback" } },
    plugins: [
      {
        name: "cut-feedback",
        resolveId: (id) => (id === "cut-feedback" ? id : null),
        load: (id) => (id === "cut-feedback" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    hasTouch: true,
    viewport: { width: 320, height: 650 },
  });
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><div id="app"></div>',
    }),
  );
  await page.goto("http://catalog.invalid/");
  await page.addStyleTag({
    content: output.find((f) => f.fileName.endsWith(".css")).source,
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  await page.waitForFunction(() => !!window.draw);
  const sizes = () =>
    page
      .locator(".cg-images,.art")
      .evaluateAll((nodes) =>
        nodes.map((node) => [node.offsetWidth, node.offsetHeight]),
      );
  const baseline = await sizes();
  assert.equal(baseline.length, 2);
  const labels = page.locator(".directory-cut-status:visible");
  assert.equal(await labels.count(), 0);
  for (const [state, text] of Object.entries({
    pending: "待加载",
    loading: "加载中",
    retry: "稍后重试",
    limited: "已限流",
    login: "需登录 Circle.ms",
    paused: "读图已暂停",
    wrongEvent: "届次不符",
    unavailable: "加载失败",
  })) {
    await page.evaluate((state) => statusForBoth(state), state);
    assert.deepEqual(await labels.allTextContents(), [text, text]);
    assert.deepEqual(await sizes(), baseline);
  }
  for (const language of ["en", "ja", "ko", "zh-TW"]) {
    await page.evaluate((language) => {
      document.documentElement.dataset.theme = "dark";
      localStorage["cmcomp.lang"] = language;
      draw();
      statusForBoth("retry");
    }, language);
    assert.equal(await labels.count(), 2);
    assert.ok(
      await labels.evaluateAll((nodes) =>
        nodes.every((node) => {
          const bounds = node.parentElement.getBoundingClientRect();
          const box = node.getBoundingClientRect();
          return (
            node.textContent !== "稍后重试" &&
            box.left >= bounds.left &&
            box.right <= bounds.right &&
            box.top >= bounds.top &&
            box.bottom <= bounds.bottom
          );
        }),
      ),
    );
  }
  await page.evaluate(() => {
    statusForBoth();
    draw("data:image/png;base64,AA==");
  });
  await page.locator(".cut-error").nth(1).waitFor();
  assert.equal(await labels.count(), 0);
  const valid =
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
  await page.evaluate((url) => draw(url), valid);
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".cg-images img,.art img")].filter(
        (el) => el.naturalWidth,
      ).length === 2,
  );
  assert.equal(await page.locator(".cut-error").count(), 0);
  assert.deepEqual(await sizes(), baseline);
  // A temporary failure must not poison a URL beyond its current use.
  await page.locator(".art img").dispatchEvent("error");
  await page.locator(".art .cut-error").waitFor();
  await page.evaluate((url) => draw(url + "#new"), valid);
  await page.locator(".art img").waitFor();
  await page.evaluate((url) => draw(url), valid);
  await page.locator(".art img").waitFor();
  await page.evaluate((url) => {
    draw(url, "ア01ab");
    statusForBoth("loading");
  }, valid);
  assert.ok(
    await page
      .locator(".cg-double img")
      .evaluate(
        (img) =>
          img.getBoundingClientRect().right <=
          img.nextElementSibling.getBoundingClientRect().left,
      ),
  );
});
