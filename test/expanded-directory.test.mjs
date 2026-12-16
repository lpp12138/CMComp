import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.mjs";

test("manual Circle search tries the original before a Japanese alias, preserves input and respects the expansion toggle", async (t) => {
  if (!existsSync(new URL("../dist/index.html", import.meta.url)))
    return t.skip("Run npm run build first");
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium)
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, headless: true });
        break;
      } catch {}
    }
  if (!browser) return t.skip("Chrome / Chromium unavailable");

  const dir = await mkdtemp(join(tmpdir(), "cmcomp-expanded-directory-"));
  const app = createApp(dir, { CMCOMP_MODE: "combined" });
  t.after(async () => {
    await browser.close();
    const closed = once(app, "close");
    app.close();
    app.closeAllConnections();
    await closed;
    await rm(dir, { recursive: true, force: true });
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const base = "http://127.0.0.1:" + app.address().port;
  const original = "蔚蓝档案";
  const alias = "ブルアカ";
  const circle = "Snow Garden";
  const catalog = "https://webcatalog.circle.ms/circle/list?day=2";
  for (const enabled of [true, false]) {
    const page = await browser.newPage({
      locale: "zh-CN",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(12000);
    const errors = [],
      calls = [],
      asks = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const button = (name) =>
      page.getByRole("button", { name, exact: true }).first();
    let screen = {
      status: "ready",
      url: catalog,
      rows: [],
      visibleIds: [],
      more: false,
    };
    await page.route("**/api/agent/webcatalog", (route) => {
      const { action, query, day } = route.request().postDataJSON();
      if (action === "search") {
        calls.push([query, day]);
        const hit = query === alias;
        screen = {
          status: hit ? "ready" : "empty",
          message: hit ? "" : "当前屏幕没有社团",
          url: catalog + "&keyword=" + encodeURIComponent(query),
          rows: hit
            ? [{ webId: "9901", day: 2, space: "ア16ab", name: circle }]
            : [],
          visibleIds: hit ? ["9901"] : [],
          more: false,
        };
      }
      return route.fulfill({ json: screen });
    });
    await page.route("**/api/agent/chat", (route) => {
      asks.push(route.request().postDataJSON());
      return route.fulfill({ json: { text: JSON.stringify([alias]) } });
    });

    await page.goto(base);
    await button("本地设置").click();
    await page.getByLabel("接口地址", { exact: true }).fill(base + "/v1");
    await page.getByLabel("模型名称", { exact: true }).fill("grok-4.7-latest");
    const toggle = page.getByRole("checkbox", { name: "社团列表扩展搜索" });
    assert.equal(await toggle.isChecked(), true);
    const effort = page.getByLabel("扩词思考强度", { exact: true });
    await page.getByText("扩词请求设置 · 低强度", { exact: true }).waitFor();
    await effort.selectOption("low");
    await page.getByLabel("扩词等待时间", { exact: true }).selectOption("45");
    if (!enabled) {
      await toggle.uncheck();
      assert.equal(await effort.count(), 0);
    }
    await button("保存设置").click();
    await page.reload();
    await button("社团列表").click();
    await button("官网目录").click();
    // The automatic resume should restore the second-day search context.
    await page
      .locator(".days button.active")
      .filter({ hasText: "Day 2" })
      .waitFor();
    const input = page.getByLabel("Circle.ms 网页关键词");
    await input.fill(original);
    await page
      .locator(".wc-inline")
      .getByRole("button", { name: "搜索" })
      .click();
    if (enabled) {
      await page
        .locator(".cg-name")
        .filter({ hasText: circle })
        .first()
        .waitFor();
      assert.deepEqual(calls, [
        [original, 2],
        [alias, 2],
      ]);
      assert.equal(asks.length, 1);
      assert.equal(asks[0].expandEffort, "low");
      assert.deepEqual(asks[0].messages.at(-1), {
        role: "user",
        content: original,
      });
    } else {
      await page
        .locator(".wc-status")
        .filter({ hasText: "当前屏幕没有社团" })
        .waitFor();
      assert.deepEqual(calls, [[original, 2]]);
      assert.equal(asks.length, 0);
    }
    assert.equal(await input.inputValue(), original);
    if (enabled) {
      await page.getByRole("button", { name: /^本地社团/ }).click();
      const local = page.getByLabel("搜索社团、作者、题材、简介、摊位号或物品");
      await local.fill("蔚蓝");
      await local.fill(original);
      await page.locator(".wc-status").filter({ hasText: alias }).waitFor();
      assert.equal(asks.length, 2);
      assert.equal(asks[1].expandEffort, "low");
      assert.equal(asks[1].messages.at(-1).content, original);
      assert.equal(calls.length, 2);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});
