import assert from "node:assert/strict";
import test from "node:test";

test("摊位详情在横屏安全区和大字号下保留操作空间", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium) return t.skip("playwright-core unavailable");
  let browser;
  for (const channel of [undefined, "chrome", "msedge"]) {
    try {
      browser = await chromium.launch({ channel });
      break;
    } catch {}
  }
  if (!browser) return t.skip("Chromium unavailable");
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 667, height: 375 },
    isMobile: true,
    hasTouch: true,
  });
  const cdp = await page.context().newCDPSession(page);
  await page.setContent(`<!doctype html>
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
    <body style="margin:0"><dialog class="booth-sheet">
      <div class="dialogtitle"><h2>摊位详情</h2><button class="flat">关闭</button></div>
      <form method="dialog"><label>数量<input type="number" value="1"></label>
        <small>购物记录</small><button>保存</button></form>
    </dialog></body>`);
  for (const path of ["src/style.css", "src/next.css"]) await page.addStyleTag({ path });
  await page.evaluate(() => document.querySelector("dialog").showModal());

  await t.test("125 左右独立避让并保留底部间距", async () => {
    for (const [left, right] of [[47, 8], [0, 44], [0, 0]]) {
      await cdp.send("Emulation.setSafeAreaInsetsOverride", {
        insets: { left, right, bottom: 21 },
      });
      const edges = await page.locator("dialog").evaluate((sheet) => {
        const box = sheet.querySelector(".dialogtitle").getBoundingClientRect();
        return [box.left, innerWidth - box.right, parseFloat(getComputedStyle(sheet).paddingBottom)];
      });
      assert.deepEqual(edges, [Math.max(16, left), Math.max(16, right), 41]);
    }
  });
  await t.test("159 浏览器默认字号与应用倍率叠加一次", async () => {
    for (const [standard, scale] of [[16, 1], [20, 1], [20, 1.4]]) {
      await cdp.send("Page.setFontSizes", { fontSizes: { standard } });
      const sizes = await page.evaluate((scale) => {
        document.documentElement.style.setProperty("--type-scale", scale);
        const sheet = document.querySelector("dialog");
        return [
          ...["html", "button", "small", "input"].map((s) =>
            parseFloat(getComputedStyle(document.querySelector(s)).fontSize)),
          sheet.scrollWidth - sheet.clientWidth,
        ];
      }, scale);
      const base = standard / 16 * scale;
      const expected = [14 * base, 14 * base, 12 * base, Math.max(16, 14 * base), 0];
      sizes.forEach((size, i) => assert.ok(Math.abs(size - expected[i]) < 0.01,
        `standard=${standard} scale=${scale}: ${sizes} expected ${expected}`));
    }
  });
});
