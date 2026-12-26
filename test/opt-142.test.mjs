import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";
import viteConfig from "../vite.config.js";

test("IME Escape keeps both chat and memory drafts open", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const input = "chat-escape-test";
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
                return React.createElement(AgentChat, { ctx, options: {}, mini, setMini });
              }
              createRoot(document.querySelector("main")).render(React.createElement(App));
            `
            : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(5000);
  await page.route("**/*", (route) =>
    route.request().url() === "http://localhost/"
      ? route.fulfill({ contentType: "text/html", body: "<main></main>" })
      : route.abort(),
  );
  await page.goto("http://localhost/");
  await page.addScriptTag({
    type: "module",
    content: output.find((file) => file.isEntry).code,
  });

  const draft = page.locator(".ac-compose textarea");
  const note = page.locator(".ac-memory textarea");
  for (const field of [draft, note]) {
    if (field === note) await page.locator(".ac-memory-open").click();
    await field.fill("草稿");
    for (const ime of [{ isComposing: true }, { keyCode: 229 }]) {
      await field.dispatchEvent("keydown", { key: "Escape", ...ime });
      assert.ok(await field.isVisible());
      assert.equal(await field.inputValue(), "草稿");
    }
  }
  await note.press("Escape");
  await note.waitFor({ state: "detached" });
  assert.ok(await draft.isVisible());
  assert.equal(await draft.inputValue(), "草稿");
  await draft.press("Escape");
  await page.locator(".ac-panel").waitFor({ state: "hidden" });
  assert.ok(await page.locator(".ac-launch").isVisible());
});
