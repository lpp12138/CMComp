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
      async scan(targets, signal, mode, progress) {
        if (window.delay) {
          window.pending = { signal, progress };
          await new Promise(resolve => window.pending.release = resolve);
          return targets.map(({id}) => ({id, status:"ready", candidates:[{
            confident:true, menuUrl:"https://example.invalid/stale", images:[],
          }]}));
        }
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
  // Timeout applies to the whole batch, even with a reader that ignores abort.
  const timeout = page.getByLabel("本批品书查找超时");
  assert.equal(await timeout.inputValue(), "0");
  await timeout.selectOption("30");
  await page.reload();
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  assert.equal(await timeout.inputValue(), "30");
  await page.clock.install();
  await page.evaluate(() => (window.delay = true));
  await fill.click();
  await page.waitForFunction(() => window.pending);
  assert.ok(await timeout.isDisabled());
  await page.clock.fastForward(28000);
  assert.equal(await page.evaluate(() => pending.signal.aborted), false);
  await page.clock.fastForward(3000);
  await page
    .getByRole("alert")
    .filter({ hasText: /本批查找超时/ })
    .waitFor();
  assert.equal(
    await page.evaluate(() => pending.signal.reason.name),
    "TimeoutError",
  );
  assert.deepEqual(await page.evaluate(() => calls), []);
  assert.ok(await fill.isEnabled());
  await timeout.selectOption("120");
  await page.evaluate(() => (window.delay = false));
  await fill.click();
  await page.waitForFunction(() => calls.length === 2);
  await page.evaluate(() => {
    pending.progress("stale progress");
    pending.release();
  });
  await page.clock.fastForward(1000);
  assert.deepEqual(await page.evaluate(() => calls), [
    ["scan", "a", "d"],
    [
      "apply",
      { id: "a", menuUrl: "https://example.invalid/a" },
      { id: "d", menuUrl: "https://example.invalid/d" },
    ],
  ]);
  assert.ok(await timeout.isEnabled());
  assert.equal(await page.getByText("stale progress").count(), 0);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw Error("quota");
    };
  });
  await timeout.selectOption("60");
  await page.getByText(/超时设置未能保存/).waitFor();
  assert.equal(await timeout.inputValue(), "60");
  assert.deepEqual(errors, []);
});
