import assert from "node:assert/strict";
import test from "node:test";

test("现场模式的小队筛选下拉框在窄屏保持至少 46px", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium) return t.skip("playwright-core unavailable");
  const browser = await chromium.launch().catch(() =>
    chromium.launch({ channel: "chrome" }).catch(() => null),
  );
  if (!browser) return t.skip("Chromium unavailable");
  t.after(() => browser.close());
  const page = await browser.newPage({ isMobile: true, hasTouch: true });
  await page.setContent(`<!doctype html>
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <main><div class="team-list panel"><div class="team-filters">
      <input type="search">
      <select><option>全部成员</option></select>
      <select><option>全部展馆</option></select>
      <select><option>全部进度</option></select>
    </div></div></main>`);
  for (const file of ["team-directory", "team-mobile", "style", "next", "field"])
    await page.addStyleTag({ path: `src/${file}.css` });
  for (const width of [320, 390, 740, 741]) {
    await page.setViewportSize({ width, height: 844 });
    for (const density of ["standard", "field"]) {
      const heights = await page.evaluate((density) => {
        document.documentElement.dataset.density = density;
        return Array.from(document.querySelectorAll(".team-filters select"), (el) =>
          el.getBoundingClientRect().height,
        );
      }, density);
      if (density === "field" || width <= 740)
        assert.ok(
          heights.length === 3 &&
            heights.every((h) => h >= (density === "field" ? 46 : 42)),
          `${width}px ${density} heights: ${heights}`,
        );
    }
  }
});
