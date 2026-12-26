import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";

test("the catalog spacer adds no blank row after a full mobile line", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 320, height: 720 },
    hasTouch: true,
  });
  await page.setContent(
    '<div class="cg-wrap" style="width:264px"><div class="cg-grid"></div></div>',
  );
  await page.addStyleTag({ path: "src/cataloggrid.css" });
  for (const placement of [false, true]) {
    const gap = placement ? 8 : 2;
    const result = await page.evaluate((placement) => {
      const grid = document.querySelector(".cg-grid");
      grid.parentElement.classList.toggle("cg-placement", placement);
      const card = '<div class="cg-card" style="height:60px"></div>';
      grid.innerHTML = card.repeat(2);
      const pairHeight = grid.offsetHeight;
      const track = grid.firstChild.offsetWidth;
      const space =
        grid.lastChild.offsetLeft - grid.firstChild.offsetLeft - track;
      grid.lastChild.remove();
      const single = grid.firstChild.offsetWidth;
      grid.firstChild.classList.add("cg-double");
      return {
        pairHeight,
        track,
        space,
        single,
        doubleWidth: grid.firstChild.offsetWidth,
        doubleHeight: grid.offsetHeight,
      };
    }, placement);
    assert.deepEqual(result, {
      pairHeight: 60,
      track: (264 - gap) / 2,
      space: gap,
      single: (264 - gap) / 2,
      doubleWidth: 264,
      doubleHeight: 60,
    });
  }
});
