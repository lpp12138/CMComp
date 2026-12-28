import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("circle preferences share edits while only directory controls activate ranking", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const entry = "circle-preference-settings.jsx";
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
        import React, {useState} from "react";
        import {createRoot} from "react-dom/client";
        import Discovery, {CirclePreferenceSettings} from "/src/Discovery.jsx";
        function View() {
          const [preferences,onPreferences] = useState({learn:false});
          const [filter,onChange] = useState({day:1});
          const props = {preferences,onPreferences,booths:[]};
          return <>
            <CirclePreferenceSettings {...props} unsaved />
            <Discovery {...props} filter={filter} onChange={onChange} hideSearch />
          </>;
        }
        createRoot(document.querySelector("main")).render(<View />);
      `
            : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(4000);
  await page.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><main></main>",
    }),
  );
  await page.goto("http://settings.invalid/");

  await page.addScriptTag({
    type: "module",
    content: output.find((file) => file.isEntry).code,
  });
  const settings = page.locator(".agent-box");
  const list = page.locator(".discovery");
  await settings.getByRole("alert").waitFor();
  await settings.getByRole("textbox", { name: "优先显示" }).fill("原画集");
  await settings.getByLabel("暂时隐藏").fill("写真");
  await settings.getByLabel("色号 2", { exact: true }).click();
  await settings.getByRole("checkbox").check();
  const preferred = list.getByText("偏好优先", { exact: true });
  assert.equal(await preferred.getAttribute("aria-pressed"), "false");
  await list.getByLabel("设置社团偏好").click();
  assert.equal(
    await list.getByRole("textbox", { name: "优先显示" }).inputValue(),
    "原画集",
  );
  assert.equal(await list.getByLabel("暂时隐藏").inputValue(), "写真");
  assert.ok(await list.getByRole("checkbox").isChecked());
  const color = list.getByLabel("色号 2", { exact: true });
  assert.equal(await color.getAttribute("aria-pressed"), "true");
  await color.click();
  assert.equal(await preferred.getAttribute("aria-pressed"), "true");
  assert.equal(
    await settings
      .getByLabel("色号 2", { exact: true })
      .getAttribute("aria-pressed"),
    "false",
  );
  await list.getByText("收起设置").click();
  assert.equal(await list.getByRole("checkbox").count(), 0);
});
