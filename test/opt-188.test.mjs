import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { build } from "vite";

test("minimized chat defers history rendering while a turn completes", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Playwright Chromium");
  const [{ output }] = await build({
    configFile: false,
    define: { "process.env.NODE_ENV": '"production"' },
    publicDir: false,
    logLevel: "error",
    build: {
      write: false,
      lib: { entry: "fixture188.js", name: "ChatTest", formats: ["iife"] },
    },
    plugins: [
      {
        name: "chat-fixture",
        enforce: "pre",
        resolveId(id) {
          if (id.endsWith("fixture188.js"))
            return process.cwd() + "/fixture188.js";
        },
        load(id) {
          if (id.endsWith("/src/agent.js"))
            return "export const linked=()=>false, applyMenus=()=>{}, agentRequest=()=>{};";
          if (id.endsWith("/src/model.js"))
            return "export const chatCompletion=()=>{};";
          if (id.endsWith("/fixture188.js"))
            return `
          import React from "react";
          import {createRoot} from "react-dom/client";
          import {AgentChat} from "./src/AgentChat.jsx";
          const t = { id: "fixture", event: "C109", booths: [], items: [] };
          function App() {
            const [mini, setMini] = React.useState(false);
            return React.createElement(AgentChat, { mini, setMini, ctx: {t},
              options: { model: "fixture", base: location.origin } });
          }
          createRoot(document.body).render(React.createElement(App));
        `;
          if (id.endsWith("/agentChat.js"))
            return `
          export function runAgentTurn({ signal }) {
            return new Promise(resolve => {
              window.finishTurn = () => {
                signal.throwIfAborted();
                resolve("fixture reply");
              };
            });
          }
        `;
        },
        transform(code, id) {
          if (id.endsWith("/AgentChat.jsx"))
            return code.replace("lines.map(", "(window.walks++, lines).map(");
        },
      },
    ],
  });
  const browser = await chromium.launch({
    executablePath: chromium.executablePath(),
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => console.error(error));
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: "<body><style>.ac-scroll{height:100px;overflow:auto}</style><script>window.walks=0</script></body>",
    }),
  );
  await page.goto("https://fixture.invalid/");
  await page.addScriptTag({
    content: output.find((o) => o.type === "chunk").code,
  });
  const shortcut = page.locator(".ac-shortcuts button").last();
  for (let i = 0; i < 15; i++) await shortcut.click();
  const draft = page.locator(".ac-compose textarea");
  await draft.fill("ask");
  await page.locator(".ac-compose button.primary").click();
  await page.waitForFunction(() => !!window.finishTurn);
  const log = page.locator(".ac-scroll");
  await log.evaluate((el) => {
    el.scrollTop = 65;
    el.dispatchEvent(new Event("scroll"));
  });
  const before = await page.evaluate(() => window.walks);
  assert.ok(before > 0);
  await page.locator('[aria-label="收起助手"]').click();
  await page.evaluate(() => window.finishTurn());
  await page.locator('.ac-mini[aria-busy="false"]').waitFor();
  assert.equal(await page.evaluate(() => window.walks), before);
  await page.locator(".ac-mini").click();
  assert.equal(await log.locator(".ac-assistant").innerText(), "fixture reply");
  assert.equal(await log.evaluate((el) => el.scrollTop), 65);
  await draft.fill("draft");
  await page.locator('[aria-label="收起助手"]').click();
  await page.locator(".ac-mini").click();
  assert.equal(await draft.inputValue(), "draft");
  assert.equal(await log.evaluate((el) => el.scrollTop), 65);
});
