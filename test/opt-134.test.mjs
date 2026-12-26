import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";
import viteConfig from "../vite.config.js";

test("Chat composer stays visible while the keyboard resizes and pans the visual viewport", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const input = "chat-keyboard-test";
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input } },
    plugins: [
      viteConfig({ mode: "test" }).plugins.find(
        (plugin) => plugin.name === "omit-mobile-reader",
      ),
      {
        name: input,
        resolveId: (id) => (id === input ? id : null),
        load: (id) =>
          id === input
            ? `
              import React from "react";
              import { createRoot } from "react-dom/client";
              import { AgentChat } from "/src/AgentChat.jsx";
              const ctx = { t: { id: "demo", booths: [], items: [] } };
              function App() {
                const [mini, setMini] = React.useState(false);
                return React.createElement(AgentChat, { ctx, options: { base: "http://localhost", model: "demo" }, mini, setMini });
              }
              createRoot(document.querySelector("main")).render(React.createElement(App));
            `
            : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 390, height: 844 },
  });
  page.setDefaultTimeout(5000);
  await page.route("**/*", (route) =>
    route.request().url() === "http://localhost/"
      ? route.fulfill({ contentType: "text/html", body: "<main></main>" })
      : route.abort(),
  );
  await page.goto("http://localhost/");
  await page.addStyleTag({
    content:
      "*{box-sizing:border-box}" +
      output.find((file) => file.fileName.endsWith(".css")).source,
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((file) => file.isEntry).code,
  });
  const draft = page.locator(".ac-compose textarea");
  await draft.fill("草稿");
  const panel = page.locator(".ac-panel");
  const initial = await panel.boundingBox();
  const simulate = async (height, offsetTop, event) => {
    await page.evaluate(
      ([h, y, type]) => {
        Object.defineProperties(visualViewport, {
          height: { configurable: true, value: h },
          offsetTop: { configurable: true, value: y },
        });
        visualViewport.dispatchEvent(new Event(type));
      },
      [height, offsetTop, event],
    );
    for (const selector of [
      ".ac-head",
      ".ac-compose textarea",
      ".ac-compose button",
    ]) {
      const { y, height: size } = await page.locator(selector).boundingBox();
      assert.ok(
        y >= offsetTop && y + size <= offsetTop + height,
        `${selector} at ${y}..${y + size}, viewport ${offsetTop}..${offsetTop + height}`,
      );
    }
  };
  await simulate(415, 0, "resize");
  await simulate(415, 185, "scroll");
  await simulate(844, 0, "resize");
  assert.deepEqual(await panel.boundingBox(), initial);
  await draft.press("Escape");
  await panel.waitFor({ state: "hidden" });
  await page.locator(".ac-launch").click();
  await simulate(380, 25, "resize");
  assert.equal(await draft.inputValue(), "草稿");
});
