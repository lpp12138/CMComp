import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { preview } from "vite";

test("long chat preserves scroll and draft across minimize, then clears both", async (t) => {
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
  const browser = await chromium.launch();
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
  await page.goto(origin);
  await page.locator(".cv-find").waitFor();
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("cmcomp-personal", 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("workspace", "readwrite");
          tx.objectStore("workspace").put(
            {
              event: "C109",
              maps: {},
              booths: [
                { id: "b", name: "纸舟", space: "ア16a", hall: "东1", day: 1 },
              ],
              items: [
                {
                  id: "i",
                  boothId: "b",
                  requesterId: "self",
                  name: "测试",
                  quantity: 1,
                  price: 500,
                },
              ],
            },
            "C109",
          );
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          db.close();
        };
      }),
  );
  await page.reload();
  await page.locator(".cv-find").waitFor();
  await page.locator(".ac-launch").click();
  const log = page.locator(".ac-scroll");
  const draft = page.locator(".ac-compose textarea");
  const send = page.locator(".ac-compose button.primary");
  const shortcut = page.locator(".ac-shortcuts button").last();
  for (let i = 0; i < 20; i++) await shortcut.click();
  assert.equal(await log.locator(".ac-result").count(), 20);
  await draft.fill("   ");
  assert.ok(await send.isDisabled());
  await draft.fill("先查");
  await draft.press("Shift+Enter");
  await draft.pressSequentially("menu");
  assert.ok(await send.isEnabled());
  assert.ok(await log.evaluate((el) => el.scrollTop > 200));
  await log.evaluate((el) => (el.scrollTop = 125));
  await page.getByRole("button", { name: "收起助手" }).click();
  await page.locator(".ac-mini").click();
  await draft.waitFor();
  assert.equal(await draft.inputValue(), "先查\nmenu");
  assert.equal(await log.evaluate((el) => el.scrollTop), 125);

  // Hold replies until the reader has moved up or minimized the panel.
  const replies = Array.from({ length: 4 }, () => Promise.withResolvers());
  let request = 0;
  await page.route("**/fixture/chat/completions", async (route) => {
    const reply = (await replies[request++]?.promise) ?? "已取消";
    const message = typeof reply === "string" ? { content: reply } : reply;
    await route.fulfill({
      json: { choices: [{ message: { role: "assistant", ...message } }] },
    });
  });
  const submit = async () => {
    const pending = page.waitForRequest("**/fixture/chat/completions");
    await draft.press("Enter");
    await pending;
    assert.equal(await draft.inputValue(), "");
    assert.ok(await log.evaluate((el) => el.scrollTop > 200));
  };
  await submit();
  await log.evaluate(
    (el) =>
      new Promise((resolve) => {
        el.addEventListener("scroll", () => resolve(), { once: true });
        el.scrollTop = 140;
      }),
  );
  await draft.fill("下一条");
  replies[0].resolve("延迟回复");
  await log.getByText("延迟回复", { exact: true }).waitFor();
  assert.equal(await log.evaluate((el) => el.scrollTop), 140);
  assert.equal(await draft.inputValue(), "下一条");

  await submit();
  await page.getByRole("button", { name: "收起助手" }).click();
  replies[1].resolve("后台回复");
  // The hidden history stays mounted without rendering background updates.
  // Check completion on the launcher, then verify the actual reply on reopen.
  const minimized = page.locator('.ac-mini[aria-busy="false"]');
  await minimized.waitFor();
  const response = log.getByText("后台回复", { exact: true });
  assert.equal(await response.count(), 0);
  await minimized.click();
  await response.waitFor({ state: "visible" });
  await draft.waitFor();
  assert.ok(
    await log.evaluate(
      (el) => el.scrollHeight - el.clientHeight - el.scrollTop < 2,
    ),
  );

  // A reply under the booth detail sheet should advance only after close.
  await shortcut.click();
  await draft.fill("等一下回复");
  await submit();
  await log.locator(".ac-open").last().click();
  const detail = page.locator("dialog.booth-sheet[open]");
  await detail.waitFor();
  replies[2].resolve("详情下的回复\n".repeat(12).trim());
  await log.getByText(/详情下的回复/).waitFor({ state: "attached" });
  assert.ok(
    await log.evaluate(
      (el) => el.scrollHeight - el.clientHeight - el.scrollTop > 40,
    ),
  );
  await detail
    .getByRole("button", { name: "关闭", exact: true })
    .first()
    .click();
  await detail.waitFor({ state: "hidden" });
  await page.waitForFunction(() => {
    const el = document.querySelector(".ac-scroll");
    return el.scrollHeight - el.clientHeight - el.scrollTop < 2;
  });

  // Previous cards must not be able to minimize a pending authorization.
  await draft.fill("给纸舟添加一本新刊");
  await submit();
  replies[3].resolve({
    tool_calls: [
      {
        id: "add",
        type: "function",
        function: {
          name: "add_items",
          arguments: JSON.stringify({
            boothId: "b",
            rows: [{ name: "新刊", quantity: 1, price: 200 }],
          }),
        },
      },
    ],
  });
  const map = log.locator(".ac-map").last();
  const reject = page
    .locator(".ac-review")
    .getByRole("button", { name: "拒绝本次" });
  await reject.waitFor();
  assert.ok(await map.isDisabled());
  await map.evaluate((button) => button.click());
  assert.ok(await reject.isVisible());
  await reject.click();
  await send.waitFor();
  assert.ok(await map.isEnabled());
  await draft.fill("尚未发送");
  await page.getByRole("button", { name: "清空对话" }).click();
  await log.locator(".ac-welcome").waitFor();
  assert.equal(await draft.inputValue(), "");
  assert.ok(await send.isDisabled());
  assert.equal(await log.locator(".ac-result").count(), 0);
  assert.deepEqual(external, []);
});
