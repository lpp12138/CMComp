import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { preview } from "vite";

test("local memory survives reload and respects pause, edit, clear and deletion", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  const outDir = "output/mobile";
  if (
    !chromium ||
    !existsSync(chromium.executablePath()) ||
    !existsSync(outDir + "/index.html")
  )
    return t.skip("Build the mobile client and install Chromium first");
  const server = await preview({
    mode: "mobile",
    build: { outDir },
    preview: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => server.close());
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(5000);
  const origin = server.resolvedUrls.local[0];
  const external = [];
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(origin)) return route.continue();
    external.push(url);
    return route.abort();
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "onLine", { value: false });
    localStorage["cmcomp.agent"] = JSON.stringify({
      base: location.origin + "/fixture",
      model: "test-model",
    });
  });
  const calls = [];
  await page.route("**/fixture/chat/completions", async (route) => {
    calls.push(route.request().postDataJSON().messages);
    await route.fulfill({
      json: {
        choices: [
          { message: { role: "assistant", content: "回答" + calls.length } },
        ],
      },
    });
  });
  await page.goto(origin);
  const draft = page.locator(".ac-compose textarea");
  const panel = page.locator(".ac-memory");
  const open = () => page.locator(".ac-memory-open").click();
  const remove = () => panel.locator(".ac-memory-row button").last().click();
  const cancelDelete = async () => {
    let prompt;
    page.once("dialog", async (dialog) => {
      prompt = dialog.message();
      await dialog.dismiss();
    });
    await remove();
    assert.match(prompt, /删除.*对话/);
  };
  const back = () => panel.getByText("返回对话").click();
  const launch = () => page.locator(".ac-launch").click();
  const reload = async () => {
    await page.reload();
    await launch();
  };
  const send = async (text) => {
    await draft.fill(text);
    await draft.press("Enter");
  };
  const ask = async (text) => {
    const n = calls.length + 1;
    await send(text);
    await page
      .locator(".ac-scroll")
      .getByText("回答" + n, { exact: true })
      .waitFor();
    return JSON.stringify(calls.at(-1));
  };
  await launch();
  await send("记住：我叫星河猫");
  await page.getByText("已保存到本地记忆").waitFor();
  assert.equal(calls.length, 0);
  await reload();
  await draft.fill("草稿");
  for (const width of [320, 390, 1024]) {
    await page.setViewportSize({ width, height: 680 });
    assert.ok(
      await page
        .locator(".ac-head")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    await open();
    await panel.getByText("我叫星河猫").waitFor();
    assert.ok(
      await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    await back();
    assert.equal(await draft.inputValue(), "草稿");
  }
  assert.match(await ask("我叫什么"), /星河猫/);
  assert.doesNotMatch(calls.at(-1)[0].content, /星河猫/);
  await open();
  await cancelDelete();
  await back();
  await page.getByText("回答1").waitFor();
  await reload();
  assert.equal(await page.getByText("回答1").count(), 0);
  await send("查看记忆");
  const checks = panel.locator("input");
  await checks.last().check();
  await panel.locator(".ac-memory-row button").first().click();
  await panel.locator("textarea").fill("我叫月亮兔");
  await panel.getByText("保存修改").click();
  await back();
  const second = await ask("称呼呢");
  assert.match(second, /月亮兔/);
  assert.doesNotMatch(second, /星河猫/);
  await reload();
  await page.getByText("回答2").waitFor();
  assert.match(await ask("继续"), /回答2/);
  await open();
  await checks.first().uncheck();
  await back();
  assert.doesNotMatch(await ask("下一条"), /月亮兔|回答2/);
  await open();
  await checks.first().check();
  await back();
  await page.getByRole("button", { name: "清空对话" }).click();
  await reload();
  assert.equal(await page.getByText("回答4").count(), 0);
  assert.match(await ask("称呼"), /月亮兔/);
  await open();
  await cancelDelete();
  assert.equal(await panel.getByText("我叫月亮兔").count(), 1);
  await back();
  await page.getByText("回答5").waitFor();
  await reload();
  await page.getByText("回答5").waitFor();
  await draft.fill("仍是草稿");
  await open();
  page.once("dialog", (dialog) => dialog.accept());
  await remove();
  assert.equal(await panel.locator(".ac-memory-row").count(), 0);
  await panel.locator("textarea").fill("临时记忆");
  await panel.getByText("添加记忆").click();
  await remove();
  assert.equal(await panel.locator(".ac-memory-row").count(), 0);
  await back();
  assert.equal(await draft.inputValue(), "仍是草稿");
  assert.equal(await page.getByText("回答5").count(), 0);
  await reload();
  assert.doesNotMatch(await ask("还有吗"), /月亮兔|星河猫|回答5/);
  assert.deepEqual(external, []);
});
