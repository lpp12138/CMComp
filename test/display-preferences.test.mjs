import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { build } from "vite";

test("display settings show the effective system choices and follow live changes outside settings", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: "display-test" } },
    plugins: [
      {
        name: "display-test",
        resolveId: (id) => (id === "display-test" ? id : null),
        load: (id) =>
          id === "display-test"
            ? `
        import React from "react";
        import {createRoot} from "react-dom/client";
        import {Preferences, LanguagePreference, applyAppearance} from "/src/Preferences.jsx";
        applyAppearance();
        const root = createRoot(document.querySelector("#app"));
        root.render([React.createElement(Preferences,{key:1,t:{event:"C109"}}),React.createElement(LanguagePreference,{key:2,preference:"auto",onLanguage:()=>{}})]);
        window.closeSettings = () => root.unmount();
      `
            : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", colorScheme: "light" });
  page.setDefaultTimeout(4000);
  await page.route("https://display.invalid/", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
  );
  await page.goto("https://display.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const theme = page.getByLabel("外观");
  await theme.selectOption("auto");
  assert.equal(
    await theme.locator(":checked").textContent(),
    "跟随系统 · 浅色",
  );
  assert.equal(
    await page.locator(".pref-language :checked").textContent(),
    "跟随系统 · 简体中文",
  );
  await page.emulateMedia({ colorScheme: "dark" });
  await page
    .locator('html[data-theme="dark"] option:checked')
    .filter({ hasText: "跟随系统 · 深色" })
    .waitFor({ state: "attached" });
  await page.evaluate(() => {
    window.savedStorage = localStorage;
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: new Proxy(
        {},
        {
          set() {
            throw new DOMException("full", "QuotaExceededError");
          },
        },
      ),
    });
  });
  await theme.selectOption("light");
  await page.getByRole("alert").waitFor();
  assert.equal(await theme.inputValue(), "auto");
  await page.evaluate(() => {
    delete window.localStorage;
    Object.defineProperty(window, "localStorage", {
      value: window.savedStorage,
    });
  });
  await page.getByLabel("布局").selectOption("field");
  assert.equal(await page.getByRole("alert").count(), 0);
  await page.getByRole("slider").press("End");
  assert.equal(
    await page.getByRole("slider").getAttribute("aria-valuetext"),
    "140%",
  );
  await page.evaluate(() => window.closeSettings());
  await page.emulateMedia({ colorScheme: "light" });
  await page
    .locator('html[data-theme="light"][data-density="field"]')
    .waitFor({ state: "attached" });
});
