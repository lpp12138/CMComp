import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { printHtml } from "../src/printHtml.js";

test("offline map symbol buttons are operable by localized accessible name", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  page.setDefaultTimeout(5000);
  const blob = new Blob([
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
      "base64",
    ),
  ]);
  const pages = ["A", "B"].map((title) => ({
    title,
    blob,
    marks: [{ title, x: 0.5, y: 0.5 }],
  }));
  const button = (name) => page.getByRole("button", { name, exact: true });
  for (const [language, prev, next, less, more, close] of [
    ["zh-CN", "上一页", "下一页", "缩小", "放大", "关闭"],
    ["zh-TW", "上一頁", "下一頁", "縮小", "放大", "關閉"],
    ["en", "Previous page", "Next page", "Zoom out", "Zoom in", "Close"],
    ["ja", "前のページ", "次のページ", "縮小", "拡大", "閉じる"],
    ["ko", "이전 페이지", "다음 페이지", "축소", "확대", "닫기"],
  ]) {
    const file = await printHtml(pages, { event: "Test", language });
    await page.setContent(await file.text());
    await button("A").waitFor();
    assert.ok(await button(prev).isDisabled());
    await button(next).press("Enter");
    await button("B").waitFor();
    assert.ok(await button(next).isDisabled());
    await button(prev).press("Enter");
    await button("A").waitFor();
    await button(more).press("Space");
    assert.equal(await page.locator("#scale").innerText(), "150%");
    await button(less).press("Space");
    assert.equal(await page.locator("#scale").innerText(), "100%");
    await button("A").press("Enter");
    await button(close).press("Enter");
    assert.ok(await page.locator("#info").isHidden());
  }
});
