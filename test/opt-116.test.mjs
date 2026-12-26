import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("undo a pasted batch by row ID before submitting the shopping form", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const entry = "paste-undo-test";
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: entry } },
    plugins: [
      {
        name: "disable-recognition",
        enforce: "pre",
        resolveId: (id) =>
          ["./agentChat.js", "./model.js"].includes(id) ? id : null,
        load: (id) =>
          ({
            "./agentChat.js": "export function asImage(){throw Error()}",
            "./model.js": "export function chatCompletion(){throw Error()}",
          })[id],
      },
      {
        name: entry,
        enforce: "pre",
        resolveId: (id) => (id === entry ? id : null),
        load: (id) =>
          id === entry
            ? `
          import React from "react";
          import {createRoot} from "react-dom/client";
          import BatchItems from "/src/BatchItems.jsx";
          createRoot(document.querySelector("form")).render(React.createElement(BatchItems));
        `
            : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(10000);
  await page.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html", body: "<form></form>" }),
  );
  await page.goto("http://paste.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((file) => file.isEntry).code,
  });
  const names = page.locator("input[name=name]");
  const paste = (text) =>
    names.first().evaluate((input, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      input.dispatchEvent(
        new ClipboardEvent("paste", { bubbles: true, clipboardData }),
      );
    }, text);
  const form = () =>
    page.locator("form").evaluate((node) => [...new FormData(node)]);
  const undo = page.getByRole("button", { name: /撤回上次粘贴/ });
  await names.first().fill("新刊");
  await page.locator("[name=price]").fill("500");
  const original = await form();
  await paste("新刊\t1\t500\n挂件\t2\t300");
  assert.deepEqual(
    await names.evaluateAll((inputs) => inputs.map((input) => input.value)),
    ["新刊", "新刊", "挂件"],
  );
  assert.equal(await undo.count(), 1);
  assert.equal(await undo.getAttribute("type"), "button");
  await undo.click();
  assert.deepEqual(await form(), original);
  assert.equal(await undo.count(), 0);
  await names.first().fill("");
  await page.locator("[name=price]").fill("0");
  const blank = await form();
  await paste("甲\n乙");
  assert.equal(await names.count(), 2);
  await undo.click();
  assert.deepEqual(await form(), blank);

  await paste("甲\n乙");
  const earlier = await form();
  await paste("甲\n丙");
  await names.nth(2).fill("改名");
  await page.locator(".batch-name button").nth(1).click();
  await page.locator(".batch-total button").click();
  await names.last().fill("后来手填");
  const manual = (await form()).slice(-blank.length);
  assert.equal(manual[0][1], "后来手填");
  await undo.click();
  assert.deepEqual(await form(), [...earlier, ...manual]);
  await undo.click();
  assert.deepEqual(await form(), manual);
  assert.equal(await undo.count(), 0);
});
