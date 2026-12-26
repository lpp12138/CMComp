import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

test("A short landscape reader scrolls to its final row inside the viewport", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Playwright Chromium first");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 568, height: 320 } });
  await page.setContent(`
    <style>* { box-sizing: border-box } body { margin: 0 }</style>
    <main class="gallery"><section class="menu-reader">
      <div class="mr-bar">
        <div class="mr-progress"><b>Read 0/5</b><progress></progress></div>
        <label><input type="checkbox">Unread only</label>
        <div class="mr-nav"><button>Previous</button>1/5<button>Next</button></div>
      </div>
      <div class="mr-pane">
        ${'<article class="mr-story"><button class="mr-poster">Menu</button></article>'.repeat(5)}
      </div>
    </section></main>`);
  await page.addStyleTag({
    path: fileURLToPath(new URL("../src/menu-reader.css", import.meta.url)),
  });
  const pane = page.locator(".mr-pane");
  const cards = page.locator(".mr-story");
  const box = await pane.boundingBox();
  assert.ok(box.y + box.height <= 320, JSON.stringify(box));
  assert.equal(
    (await cards.first().boundingBox()).y,
    (await cards.nth(1).boundingBox()).y,
  );
  await pane.hover();
  await page.mouse.wheel(0, 2000);
  await page.waitForFunction(
    () => {
      const el = document.querySelector(".mr-pane");
      return (
        el.scrollTop > 0 &&
        el.scrollTop + el.clientHeight >= el.scrollHeight - 1
      );
    },
    null,
    { timeout: 5000 },
  );
  assert.ok((await cards.last().boundingBox()).y < box.y + box.height);
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await page.setViewportSize({ width: 320, height: 568 });
  assert.ok(
    (await cards.nth(1).boundingBox()).y >
      (await cards.first().boundingBox()).y,
  );
  assert.ok(Math.abs((await pane.boundingBox()).height - 568 * 0.72) < 1);
});
