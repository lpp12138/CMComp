import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("search settings update open suggestions across tabs and allow clearing while paused", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const entry = "history-settings";
  const { output } = await build({
    logLevel: "error",
    envFile: false,
    build: {
      write: false,
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
    plugins: [
      {
        name: entry,
        resolveId: (id) => (id === entry ? id : null),
        load: (id) =>
          id === entry
            ? `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {SearchHistorySettings} from "/src/SearchHistorySettings.jsx";
      import {SearchHistory,saveSearch} from "/src/SearchHistory.jsx";
      window.saveSearch=saveSearch;
      createRoot(document.querySelector("main")).render(React.createElement(React.Fragment,null,
        React.createElement(SearchHistorySettings), React.createElement("input",{type:"search"}), React.createElement(SearchHistory)));
    `
            : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ locale: "zh-CN" });
  context.setDefaultTimeout(4000);
  await context.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><main></main>",
    }),
  );
  const page = await context.newPage(),
    other = await context.newPage();
  async function open(tab) {
    await tab.goto("http://settings.invalid/?event=C110");
    await tab.addScriptTag({
      type: "module",
      content: output.find((file) => file.isEntry).code,
    });
    await tab.getByRole("checkbox").waitFor();
  }
  await open(page);
  await open(other);
  const toggle = page.getByRole("checkbox"),
    clear = page.getByText("清空本届搜索记录"),
    count = page.getByRole("status");
  assert.ok(await clear.isDisabled());
  await page.evaluate(() => window.saveSearch("previous", 1));
  await count.getByText(/1 条/).waitFor();
  await other.getByRole("searchbox").click();
  await other.getByText("previous").waitFor();
  await toggle.uncheck();
  await other.getByText("previous").waitFor({ state: "hidden" });
  await other.evaluate(() => window.saveSearch("do not store", 1));
  await open(page);
  assert.ok(!(await toggle.isChecked()));
  assert.match(await count.innerText(), /1 条/);
  await clear.click();
  await page.getByText("取消").click();
  await clear.click();
  await page.getByText("确认清空").click();
  await count.getByText(/0 条/).waitFor();
  await toggle.check();
  await other.evaluate(() => window.saveSearch("new", 1));
  await count.getByText(/1 条/).waitFor();
  await other.getByRole("searchbox").click();
  await other.getByText("new").waitFor();
  assert.equal(await other.locator(".recent-pick").count(), 1);
});
