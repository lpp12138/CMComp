import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { build } from "vite";

test("menu filters preserve single-circle selection through preview, exclusion and automatic fill", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const fixture = `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import MenusScan from "/src/MenusScan.jsx";
    const booths = [
      { id: "a", name: "Alpha", space: "A01", marked: true },
      { id: "b", name: "Beta", space: "B02" },
      { id: "c", name: "Gamma", space: "C03", imageUrl: "/saved", marked: true },
      { id: "d", name: "Delta", space: "D04", marked: true },
    ];
    window.calls = [];
    const client = {
      async scan(targets) {
        window.calls.push(["scan", ...targets.map(b => b.id)]);
        return targets.map(({ id }) => ({
          id, status: "ready",
          candidates: [{ confident: true, menuUrl: "https://example.invalid/" + id, images: [] }],
        }));
      },
      async apply(batch) {
        window.calls.push(["apply", ...batch]);
        return batch.length;
      },
    };
    createRoot(document.querySelector("#app")).render(
      React.createElement(MenusScan, {
        booths, event: "C109", provider: "reader", model: "fixture", ...client,
      }),
    );
  `;
  const modules = {
    "menu-scope-test": fixture,
    "virtual:native-session":
      'export function runCatalog(){throw Error("unexpected native request")}',
    "virtual:mobile-reader": 'throw Error("unexpected mobile reader request")',
  };
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: "menu-scope-test" } },
    plugins: [
      {
        name: "menu-scope-test",
        resolveId: (id) => (Object.hasOwn(modules, id) ? id : null),
        load: (id) => modules[id] ?? null,
      },
    ],
  });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const url = "http://menu-scope.invalid/";
  await page.route("**/*", (r) =>
    r.request().url() === url
      ? r.fulfill({ contentType: "text/html", body: '<div id="app"></div>' })
      : r.abort(),
  );
  await page.goto(url);
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const select = page.getByLabel("查找范围");
  const marked = page.getByLabel("仅星标");
  const missing = page.getByLabel("仅缺少品书");
  const preview = page.getByRole("button", { name: "仅预览" });
  const fill = page.getByRole("button", { name: "寻找并补齐品书" });
  async function check(id, count) {
    assert.equal(await select.inputValue(), id);
    assert.equal(
      await page.locator(".ms-scope strong").innerText(),
      "C109 · " + count + " 个摊位",
    );
    assert.equal(await preview.isDisabled(), count === 0);
    assert.equal(await fill.isDisabled(), count === 0);
  }
  await check("", 2);
  await missing.uncheck();
  await select.selectOption("c");
  await missing.check();
  await check("c", 0);
  await missing.uncheck();
  await check("c", 1);
  await marked.uncheck();
  await select.selectOption("b");
  await missing.check();
  await check("b", 1);
  await preview.click();
  await page.getByRole("button", { name: /补齐已核实项/ }).waitFor();
  await marked.check();
  await check("b", 0);
  assert.deepEqual(await page.evaluate(() => window.calls), [["scan", "b"]]);
  await marked.uncheck();
  await check("b", 1);
  await fill.click();
  await page.waitForFunction(() => window.calls.length === 3);
  assert.deepEqual(await page.evaluate(() => window.calls), [
    ["scan", "b"],
    ["scan", "b"],
    ["apply", { id: "b", menuUrl: "https://example.invalid/b" }],
  ]);
  await select.selectOption("");
  await check("", 3);
  assert.deepEqual(errors, []);
});
