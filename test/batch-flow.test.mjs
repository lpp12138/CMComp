import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { build } from "vite";

test("batch drafts survive paste, canceled recognition, repeated results and booth changes", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const modules = {
    "batch-test": `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {flushSync} from "react-dom";
    import BatchItems from "/src/BatchItems.jsx";
    const root=createRoot(document.querySelector("#app"));
    window.confirm=()=>true;
    window.requests=[];
    window.draw=(id,imageUrl=id)=>flushSync(()=>root.render(React.createElement(BatchItems,{booth:{id,imageUrl}, options:{base:"local",model:"stub"}})));
    draw("a");
  `,
    "./agentChat.js": `
      window.pendingImages=[];
      export async function asImage(url,remaining,signal){
        if(url.startsWith("slow")){
          const r=Promise.withResolvers();
          window.pendingImages.push({...r,signal});
          await r.promise;
        }
        return {url};
      }
    `,
    "./model.js":
      "export function chatCompletion(){const r=Promise.withResolvers();window.requests.push(r);return r.promise}",
  };
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: {
      write: false,
      rolldownOptions: {
        input: "batch-test",
        output: { codeSplitting: false },
      },
    },
    plugins: [
      {
        name: "batch-test",
        enforce: "pre",
        resolveId: (id) => (Object.hasOwn(modules, id) ? id : null),
        load: (id) => modules[id] ?? null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(4000);
  await page.route("**/*", (r) =>
    r.fulfill({ contentType: "text/html", body: '<form id="app"></form>' }),
  );
  await page.goto("http://batch.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const rows = page.locator(".batch-row");
  const recognize = page.locator(".batch-items > button");
  await rows.first().locator("summary").click();
  await rows.first().locator("[name=bundle]").fill("手写");
  const paste = (text) =>
    rows
      .first()
      .locator("[name=name]")
      .evaluate((el, text) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", text);
        el.dispatchEvent(
          new ClipboardEvent("paste", { bubbles: true, clipboardData }),
        );
      }, text);
  await paste("名称\t数量\t总价\n新刊\t2\t1000");
  await page.getByText("请按物品名称、数量、单价的顺序复制").waitFor();
  assert.equal(await rows.count(), 1);
  await paste("名称\n新刊\n挂件");
  assert.equal(await rows.count(), 3);
  assert.equal(
    await rows.first().locator("[name=bundle]").inputValue(),
    "手写",
  );
  const resolve = (i) =>
    page.evaluate(async (i) => {
      requests[i].resolve({
        content: JSON.stringify([{ name: "AI", price: 500 }]),
      });
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
    }, i);
  await recognize.click();
  await page.evaluate(() => draw("b"));
  await recognize.click();
  await resolve(0);
  assert.equal(await rows.count(), 3);
  assert.equal(await recognize.textContent(), "停止识别");
  await recognize.click();
  assert.equal(await recognize.textContent(), "AI 识别品书商品");
  await recognize.click();
  await resolve(1);
  assert.equal(await rows.count(), 3);
  assert.equal(await recognize.textContent(), "停止识别");
  await resolve(2);
  assert.equal(await rows.count(), 4);
  await rows.last().locator("[name=quantity]").fill("3");
  await recognize.click();
  await resolve(3);
  assert.equal(await rows.count(), 4);
  assert.equal(await rows.last().locator("[name=quantity]").inputValue(), "3");
  await paste("名称\t数量\t单价（円）\n商品\t2\t¥1,000");
  const product = rows.nth(1);
  assert.equal(await product.locator("[name=price]").inputValue(), "1000");
  assert.equal(await product.locator("[name=quantity]").inputValue(), "2");

  const names = () =>
    page.evaluate(() => new FormData(document.forms[0]).getAll("name"));
  await page.evaluate(() => draw("a", "slow-1"));
  assert.deepEqual(await names(), ["", "商品", "新刊", "挂件"]);
  await recognize.click();
  await page.evaluate(() => draw("a", "slow-2"));
  await recognize.click();
  await recognize.click();
  await page.getByText("已停止").waitFor();
  await recognize.click();
  assert.deepEqual(
    await page.evaluate(() => pendingImages.map((r) => r.signal.aborted)),
    [true, true, false],
  );
  await page.evaluate(() => {
    pendingImages[0].resolve();
    pendingImages[1].resolve();
  });
  assert.equal(await page.evaluate(() => requests.length), 4);
  assert.equal(await recognize.textContent(), "停止识别");
  await page.evaluate(() => pendingImages[2].resolve());
  await resolve(4);
  assert.equal(await rows.last().locator("[name=quantity]").inputValue(), "1");
  await rows.last().locator("[name=name]").fill("摊位 A");
  await page.evaluate(() => draw("b"));
  assert.deepEqual(await names(), ["", "商品", "新刊", "挂件", "AI"]);
  assert.equal(await rows.last().locator("[name=quantity]").inputValue(), "3");
  await page.evaluate(() => draw("a"));
  assert.deepEqual(await names(), ["", "商品", "新刊", "挂件", "摊位 A"]);

  // With only recognized rows, a new booth needs an editable empty field.
  for (let i = 0; i < 4; i++) await rows.first().locator("button").click();
  await page.evaluate(() => draw("c"));
  assert.deepEqual(await names(), [""]);
  await rows.first().locator("[name=name]").fill("手填");
  await page.evaluate(() => draw("b"));
  assert.deepEqual(await names(), ["AI", "手填"]);
});
