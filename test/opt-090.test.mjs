import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { build } from "vite";

test("clearing legacy images is independent of the settings probe", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const entry = "cache-clear-test";
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: entry } },
    plugins: [
      {
        name: entry,
        resolveId: (id) => (id === entry ? id : null),
        load: (id) =>
          id === entry
            ? `
              import React from "react";
              import {createRoot} from "react-dom/client";
              import {CacheSettings} from "/src/CacheSettings.jsx";
              import {tripImageCache} from "/src/offline.js";
              import {menuCachePolicy} from "/src/menuCache.js";
              const cache = await caches.open(tripImageCache);
              await cache.put("/old",new Response("image"));
              await caches.open("unrelated");
              function Settings() {
                const [policy, set] = React.useState(menuCachePolicy);
                return React.createElement(CacheSettings, {policy, change: patch => set({...policy, ...patch})});
              }
              createRoot(document.body).render(React.createElement(Settings));
            `
            : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  await t.test(
    "retry usage reads and distinguish unsaved limits from active ones",
    async (s) => {
      const page = await browser.newPage({ locale: "zh-CN" });
      s.after(() => page.close());
      await page.route("**/*", (route) =>
        route.fulfill({ body: "<body></body>", contentType: "text/html" }),
      );
      await page.goto("https://cache.test/");
      await page.evaluate(() => {
        indexedDB.open = () => {
          throw new Error("unavailable");
        };
      });
      await page.addScriptTag({
        type: "module",
        content: output.find((f) => f.isEntry).code,
      });
      await page.getByText("无法读取图片缓存").waitFor();
      await page.evaluate(() => delete indexedDB.open);
      await page.getByRole("button", { name: "重试" }).click();
      await page.getByText("已缓存 0 张图片").waitFor();
      const limit = page.getByLabel("容量上限");
      await limit.selectOption("64");
      await page.getByText(/保存后应用新设置/).waitFor();
      assert.equal(await page.getByText(/当前上限 256 MB/).count(), 1);
      await page.getByRole("checkbox").uncheck();
      assert.equal(await limit.isDisabled(), true);
      await page.getByText(/关闭并保存后会清空/).waitFor();
    },
  );
  for (const mode of ["pending", "rejected", "delete error"]) {
    await t.test(mode, async (s) => {
      const page = await browser.newPage({ locale: "zh-CN" });
      s.after(() => page.close());
      await page.route("**/*", (route) =>
        route.fulfill({ body: "<body></body>", contentType: "text/html" }),
      );
      await page.goto("https://cache.test/");
      await page.evaluate((mode) => {
        window.probe = Promise.withResolvers();
        caches.has = () => {
          window.started = true;
          if (mode !== "pending") probe.reject(new Error("probe unavailable"));
          return probe.promise;
        };
        if (mode === "delete error")
          caches.delete = async () => {
            throw new Error("delete failed");
          };
      }, mode);
      await page.addScriptTag({
        type: "module",
        content: output.find((f) => f.isEntry).code,
      });
      await page.waitForFunction(() => window.started);
      const button = page.getByRole("button", { name: "清空图片缓存" });
      await button.click();
      const status = page.getByRole("status");
      await status.filter({ hasText: "清空" }).waitFor();
      if (mode === "delete error") {
        assert.match(await status.textContent(), /未完全清空/);
        await page.evaluate(() => delete caches.delete);
        await button.click();
        await status.filter({ hasText: "已清空" }).waitFor();
      }
      assert.equal(await status.textContent(), "图片缓存已清空");
      assert.deepEqual(await page.evaluate(() => caches.keys()), ["unrelated"]);
      await page.evaluate(async () => {
        probe.resolve(true);
        await new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        );
      });
      assert.equal(await page.getByText(/另有旧版离线图片/).count(), 0);
    });
  }
});
