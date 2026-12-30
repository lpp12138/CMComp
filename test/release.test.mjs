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
    define: { "import.meta.env.VITE_RELEASE_TAG": JSON.stringify("") },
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
  await page.addInitScript(() => {
    window.cmcompReleaseTag = sessionStorage.mockRelease ?? "release-9";
  });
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
  await panel.getByText(/上次成功检查/).waitFor();
  assert.equal(
    await panel.locator("a").getAttribute("href"),
    "https://github.com/lpp12138/CMComp/releases",
  );
  await panel.getByRole("button").click();
  await panel.getByText("暂无新版本").waitFor();
  assert.equal(await page.locator(".update-dot").count(), 0);
  assert.equal(calls, 3);
  await panel.getByRole("checkbox").check();
  const frequency = panel.getByLabel("检查频率");
  assert.equal(await frequency.inputValue(), "1");
  await panel.getByText(/下次自动检查/).waitFor();
  await page.clock.fastForward("23:59:00");
  assert.equal(calls, 3);
  const next = page.waitForResponse(/releases\/latest$/);
  await page.clock.fastForward("01:01");
  await next;
  assert.equal(calls, 4);
  await panel.getByText("暂无新版本").waitFor();
  await frequency.selectOption("7");
  await page.reload();
  await open();
  assert.equal(await frequency.inputValue(), "7");
  await page.clock.fastForward(6 * 86400000);
  assert.equal(calls, 4);
  await page.context().setOffline(true);
  await panel.getByText(/当前离线/).waitFor();
  assert.ok(await panel.getByRole("button").isDisabled());
  await page.clock.fastForward(86400000);
  assert.equal(calls, 4);
  const reconnect = page.waitForResponse(/releases\/latest$/);
  await page.context().setOffline(false);
  await reconnect;
  assert.equal(calls, 5);
  await panel.getByText("暂无新版本").waitFor();

  // An unavailable storage backend must not silently lose preferences.
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "cmcomp.releaseCheck")
        throw new DOMException("quota", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await panel.getByRole("checkbox").uncheck();
  await panel.getByText(/更新设置未能保存/).waitFor();
  assert.equal(await frequency.count(), 0);

  // macOS loads the web UI from an independently versioned local server.
  await page.evaluate(() => {
    sessionStorage.mockRelease = "release-8";
  });
  await page.reload();
  await open();
  await panel.getByText(/当前版本.*release-8/).waitFor();
  await panel.getByText("发现新版本").waitFor();

  await page.evaluate(() => {
    sessionStorage.mockRelease = "";
    localStorage.removeItem("cmcomp.releaseCheck");
  });
  await page.reload();
  await open();
  await panel.getByText(/无法自动比较版本/).waitFor();
  await panel.getByText("尚未检查更新").waitFor();
  assert.ok(!(await panel.getByRole("checkbox").isChecked()));
  assert.equal(calls, 5);
  await panel.getByRole("button").click();
  await panel.getByText(/最新发布.*release-9/).waitFor();
  assert.equal(await panel.getByText("暂无新版本").count(), 0);
  assert.ok(
    await panel.evaluate((node) => node.scrollWidth <= node.clientWidth),
  );
});

test("Mac startup blocks missing and outdated bridges before any native read", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const server = await createServer({
    mode: "pages",
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(8000);
  const origin = server.resolvedUrls.local[0];
  await page.route("**/*", r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
  await page.addInitScript(() => {
    window.cmcompNativeLinks = true;
    if (sessionStorage.bridge) window.cmcompMacBridgeVersion = Number(sessionStorage.bridge);
    else window.cmcompReleaseTag = "release-26";
    window.calls = [];
    window.webkit = { messageHandlers: { cmcompSession: {
      async postMessage(r) {
        window.calls.push(r.slot);
        return { status: "idle", rows: [] };
      },
    } } };
  });
  await page.goto(origin);
  for (const version of [1, 2]) {
    const alert = page.locator(".client-upgrade[role=alert]");
    assert.match(await alert.innerText(), /请升级 CMComp Mac 客户端/);
    assert.equal(await alert.locator("a").getAttribute("href"), "https://github.com/lpp12138/CMComp/releases");
    assert.deepEqual(await page.evaluate(() => window.calls), []);
    assert.equal(await page.locator(".bar").count(), 0);
    await page.evaluate(v => sessionStorage.bridge = v, version);
    await page.reload();
  }
  await page.locator(".bar").first().waitFor();
  assert.equal(await page.locator(".client-upgrade").count(), 0);
});
