import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";
import viteConfig from "../vite.config.js";

test("memory settings synchronize with the assistant and isolate saved model origins", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const input = "chat-memory-settings-test";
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
              import { ChatMemorySettings } from "/src/ChatMemory.jsx";
              import { memoryKey, saveMemory } from "/src/chatMemory.js";
              const ctx = { isLocal: true, t: { id: "demo", event: "C110", booths: [], items: [] } };
              const base = "https://one.example/v1";
              window.key = memoryKey(ctx, base);
              saveMemory(window.key, { resume: true, notes: ["星河"], history: [{ role: "user", content: "旧对话" }] });
              function App() {
                const [origin, set] = React.useState(base);
                window.chooseOrigin = set;
                return React.createElement(React.Fragment, null,
                  React.createElement(ChatMemorySettings, { t: ctx.t, local: true, base: origin }),
                  React.createElement(AgentChat, { ctx, options: {base}, setMini: () => {} }));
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

  const settings = page.locator(".memory-settings");
  const chat = page.locator(".ac-panel");
  const resume = settings.getByRole("checkbox", { name: "恢复上次对话" });
  const stored = () =>
    page.evaluate(() => JSON.parse(localStorage[window.key]));
  await chat.getByText("旧对话").waitFor();
  await settings.getByText("星河").waitFor();
  await resume.uncheck();
  await chat.getByText("旧对话").waitFor({ state: "hidden" });
  await resume.check();
  assert.deepEqual((await stored()).history, []);
  await settings.locator("textarea").fill("新记忆");
  await settings.getByText("添加记忆").click();
  await chat.locator(".ac-memory-open").click();
  await chat.getByText("新记忆").waitFor();
  await chat.getByRole("checkbox", { name: "使用已保存的记忆" }).uncheck();
  assert.ok(!(await settings.getByRole("checkbox").first().isChecked()));
  await settings.locator("textarea").fill("草稿");
  await page.evaluate(() => window.chooseOrigin("https://two.example"));
  await settings.getByText("新记忆").waitFor({ state: "hidden" });
  assert.equal(await settings.locator("textarea").inputValue(), "");
  assert.ok(!(await resume.isChecked()));
  assert.ok(await settings.getByRole("checkbox").first().isChecked());
  await page.evaluate(() => window.chooseOrigin("https://one.example/v2"));
  await settings.getByText("新记忆").waitFor();
  await settings.getByRole("button", { name: "删除记忆 · 星河" }).click();
  assert.deepEqual((await stored()).notes, ["新记忆"]);
});
