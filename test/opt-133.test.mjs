import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("chat cards keep the full circle name and sync status at large text sizes", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Chromium unavailable");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const css = await readFile(
    new URL("../src/agent-chat.css", import.meta.url),
    "utf8",
  );
  await page.setContent(`
    <style>${css}
      .ac-meta { width: 155px }
      .ac-meta > * { font-size: 30px }
    </style>
    <span class="ac-meta">
      <strong>星空の下でUnbrokenCircleNameWithNoSpaces</strong>
      <small>Long auxiliary information about the artist</small>
      <small role="status">Synchronization pending retry</small>
    </span>
  `);
  const clipped = await page
    .locator(".ac-meta > *")
    .evaluateAll((items) =>
      items.map(
        (item) =>
          item.scrollHeight > item.clientHeight + 1 || item.scrollWidth > 156,
      ),
    );
  assert.deepEqual(clipped, [false, true, false]);
});
