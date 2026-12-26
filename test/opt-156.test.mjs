import assert from "node:assert/strict";
import test from "node:test";

test("156 社团搜索在普通和强制颜色模式下均可辨识键盘焦点", async (t) => {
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
  for (const forcedColors of ["none", "active"]) {
    const page = await browser.newPage({ forcedColors });
    await page.setContent(`<!doctype html>
      <div class="directory"><section class="discovery"><div class="discovery-tools">
        <div class="discovery-search"><input type="search"></div>
        <button>Next</button>
      </div></section></div>`);
    for (const path of ["src/style.css", "src/discovery.css", "src/circles.css", "src/next.css"])
      await page.addStyleTag({ path });
    const indicator = () => page.locator(".discovery-search").evaluate((box) => {
      const style = getComputedStyle(box);
      return [style.borderColor, style.outlineStyle, style.outlineWidth];
    });
    const initial = await indicator();
    await page.keyboard.press("Tab");
    assert.equal(await page.locator("input:focus-visible").count(), 1);
    const focused = await indicator();
    assert.notDeepEqual(focused, initial, forcedColors);
    await page.keyboard.press("Tab");
    assert.deepEqual(await indicator(), initial);
    await page.close();
  }
});
