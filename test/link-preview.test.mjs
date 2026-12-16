import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { preview } from "vite";

test("web links keep the underlying dialog and route creator sites separately", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (
    !chromium ||
    !existsSync(chromium.executablePath()) ||
    !existsSync("output/pages/index.html")
  )
    return t.skip("Build Pages and install Chromium first");
  const server = await preview({
    mode: "pages",
    base: "/CMComp/",
    build: { outDir: "output/pages" },
    preview: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "en",
    viewport: { width: 320, height: 700 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(5000);
  const origin = server.resolvedUrls.local[0];
  await page
    .context()
    .route(/^https:/, (r) =>
      r.fulfill({ contentType: "text/html", body: "fixture" }),
    );
  await page.goto(origin);
  await page.locator(".cv-find").waitFor();
  await page.evaluate(() => {
    const node = document.createElement("dialog");
    node.id = "detail";
    node.innerHTML =
      '<a target="_blank" href="https://example.org/shop">Shop</a><a target="_blank" href="https://x.com/user/status/123">Post</a><a target="_blank" href="https://example.booth.pm/">BOOTH</a>';
    document.body.append(node);
    node.showModal();
  });
  const reader = page.locator(".link-preview");
  await page.getByText("Shop", { exact: true }).click();
  await reader.frameLocator("iframe").getByText("fixture").waitFor();
  assert.ok(await reader.evaluate((e) => e.scrollWidth <= e.clientWidth));
  await reader.getByRole("button", { name: "Reload" }).click();
  await reader.frameLocator("iframe").getByText("fixture").waitFor();
  await page.keyboard.press("Escape");
  await reader.waitFor({ state: "detached" });
  assert.ok(await page.locator("#detail[open]").isVisible());
  await page.getByText("Post", { exact: true }).click();
  assert.equal(
    await reader.locator("iframe").getAttribute("src"),
    "https://platform.twitter.com/embed/Tweet.html?id=123",
  );
  assert.equal(
    await reader.locator("a").getAttribute("href"),
    "https://x.com/user/status/123",
  );
  await reader.getByRole("button", { name: "Close" }).click();
  const popup = page.waitForEvent("popup");
  await page.locator("#detail a").last().click();
  await (await popup).waitForURL("https://example.booth.pm/");
  assert.ok(await page.locator("#detail[open]").isVisible());
});
