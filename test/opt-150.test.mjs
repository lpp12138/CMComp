import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

test("venue loading indicator follows live reduced motion changes", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const browser = await chromium.launch({ executablePath: chromium.executablePath() });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(
    '<div class="atlas-load" role="status"><span class="cut-spinner"></span>Loading</div>',
  );
  await page.addStyleTag({
    path: fileURLToPath(new URL("../src/venue.css", import.meta.url)),
  });
  for (const reducedMotion of ["no-preference", "reduce", "no-preference"]) {
    await page.emulateMedia({ reducedMotion });
    const animations = await page.locator(".cut-spinner").evaluate((spinner) =>
      spinner.getAnimations().map((animation) => animation.animationName),
    );
    assert.deepEqual(animations, reducedMotion === "reduce" ? [] : ["cut-spin"]);
    assert.ok(await page.getByRole("status").isVisible());
  }
});
