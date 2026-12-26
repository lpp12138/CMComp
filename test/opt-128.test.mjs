import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";

function luminance(rgb) {
  const [r, g, b] = rgb.match(/\d+/g).map((channel) => {
    const n = Number(channel) / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test("batch subtotal amount remains legible when switching themes", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Playwright Chromium first");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`
    <div class="batch-items"><div class="batch-row">
      <div class="batch-sum">小计<b>¥1,200</b></div>
    </div></div>`);
  for (const name of ["style", "next", "field", "batch-items"])
    await page.addStyleTag({ path: `src/${name}.css` });
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const theme of ["dark", "light"]) {
      const colors = await page
        .locator(".batch-sum b")
        .evaluate((amount, mode) => {
          document.documentElement.dataset.theme = mode;
          return [
            getComputedStyle(amount).color,
            getComputedStyle(amount.closest(".batch-row")).backgroundColor,
          ];
        }, theme);
      const [low, high] = colors.map(luminance).sort((a, b) => a - b);
      const ratio = (high + 0.05) / (low + 0.05);
      t.diagnostic(
        `${width}px ${theme} ${colors.join(" on ")} ${ratio.toFixed(2)}:1`,
      );
      assert.ok(ratio >= 4.5);
    }
  }
});
