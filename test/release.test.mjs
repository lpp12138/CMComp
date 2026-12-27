import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { createServer } from "vite";
import { hasUpdate, releaseNumber } from "../src/release.js";

test("compare release run numbers, never guessing untagged versions", () => {
  assert.ok(hasUpdate("release-9", "release-10"));
  assert.ok(!hasUpdate("release-10", "release-9"));
  assert.ok(!hasUpdate("release-10", "release-10"));
  assert.ok(!hasUpdate(undefined, "release-10"));
  for (const tag of [
    "release-1/test",
    "v1.0.0",
    "release-4-beta",
    "release-9007199254740992",
    null,
  ])
    assert.equal(releaseNumber(tag), null);
});

test("release settings cache checks, persist opt-out and retry manually", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const server = await createServer({
    mode: "pages",
    define: { "import.meta.env.VITE_RELEASE_TAG": JSON.stringify("release-9") },
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 360, height: 720 },
  });
  page.setDefaultTimeout(8000);
  await page.clock.install();
  const origin = server.resolvedUrls.local[0];
  let calls = 0;
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(origin)) return route.continue();
    if (url !== "https://api.github.com/repos/lpp12138/CMComp/releases/latest")
      return route.abort();
    calls++;
    if (calls === 2) return route.fulfill({ status: 403 });
    return route.fulfill({
      json: { tag_name: calls === 1 ? "release-10" : "release-9" },
    });
  });
  const open = async () => {
    await page.locator(".bar .agent-link").click();
    await page.locator("#tab-updates").click();
  };
  await page.goto(origin);
  await page.locator(".bar .update-dot").waitFor();
  await open();
  const panel = page.locator("#panel-updates");
  await panel.getByText("发现新版本").waitFor();
  assert.equal(
    await panel.locator("a").getAttribute("href"),
    "https://github.com/lpp12138/CMComp/releases/tag/release-10",
  );
  await page.reload();
  await open();
  assert.equal(calls, 1);
  await panel.getByRole("checkbox").uncheck();
  await page.evaluate(() => {
    const key = "cmcomp.releaseCheck";
    localStorage[key] = JSON.stringify({
      ...JSON.parse(localStorage[key]),
      checked: 1,
    });
  });
  await page.reload();
  await open();
  assert.equal(await panel.getByRole("checkbox").isChecked(), false);
  assert.equal(calls, 1);
  await panel.getByRole("button").click();
  await panel.getByText(/检查更新失败/).waitFor();
  await panel.getByRole("button").click();
  await panel.getByText("暂无新版本").waitFor();
  assert.equal(await page.locator(".update-dot").count(), 0);
  assert.equal(calls, 3);
  await panel.getByRole("checkbox").check();
  await page.clock.fastForward("23:59:00");
  assert.equal(calls, 3);
  const next = page.waitForResponse(/releases\/latest$/);
  await page.clock.fastForward("01:01");
  await next;
  assert.equal(calls, 4);

  // macOS loads the web UI from an independently versioned local server.
  await page.addInitScript(() => {
    window.cmcompReleaseTag = "release-8";
  });
  await page.reload();
  await open();
  await panel.getByText(/当前版本.*release-8/).waitFor();
  await panel.getByText("发现新版本").waitFor();
});
