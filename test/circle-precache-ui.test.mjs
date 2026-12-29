import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";

async function setup(t) {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-offline-directory-"));
  const server = await createServer({
    cacheDir,
    server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
  });
  t.after(async () => {
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  });
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 390, height: 840 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(10000);
  await page.route("**/*", (r) =>
    r.request().url().startsWith(origin) ? r.continue() : r.abort(),
  );
  await page.goto(origin + "?event=C109");
  const directory = page.locator("nav").getByText("社团列表");
  await directory.waitFor();
  return page;
}

test("settings fetch unseen circles and preserve completed pages after a stopped refresh", async (t) => {
  const page = await setup(t);
  if (!page) return;
  const directory = page.locator("nav").getByText("社团列表");
  await page.evaluate(() => {
    localStorage["cmcomp.cards"] = "list";
    window.calls = [];
    window.times = [];
    window.chrome ??= {};
    window.chrome.runtime = {
      sendMessage: async (_, message) => {
        if (message.action === "status")
          return { enabled: true, directoryPages: true };
        const { action, directoryUrl, offset, directory } = message.input;
        if (!directory) return { status: "idle" };
        window.times.push(Date.now());
        window.calls.push([action, offset, directoryUrl]);
        if (window.calls.length === 4) return new Promise(() => {});
        const webId = String(
          551110 + (window.calls.length === 3 ? 3 : offset + 1),
        );
        return {
          status: "ready",
          url: directoryUrl,
          visibleIds: [webId],
          pageSize: 1,
          more: offset === 0,
          rows: [
            {
              webId,
              name: "Demo " + webId,
              author: "Artist",
              images: [document.createElement("canvas").toDataURL()],
              description: "Profile " + webId,
              day: 1,
              space: "ア1" + webId.at(-1) + "b",
            },
          ],
        };
      },
    };
    window.dispatchEvent(new Event("cmcomp-extension"));
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("本地设置").click();
  await page.getByRole("tab", { name: "缓存" }).click();
  const panel = page.locator(".precache-fields");
  await panel.getByLabel("日期").selectOption("1");
  await panel.getByLabel("区块").selectOption("ア");
  await panel.getByRole("searchbox").fill("Demo");
  await button("预缓存社团资料").click();
  await page.getByText(/预缓存完成.*本次已缓存 2 个社团/).waitFor();
  await page.getByText("本机已有 2 个官网社团").waitFor();
  const calls = await page.evaluate(() => window.calls);
  assert.deepEqual(
    calls.map((c) => c.slice(0, 2)),
    [
      ["search", 0],
      ["next", 1],
    ],
  );
  assert.ok(
    await page.evaluate(() => window.times[1] - window.times[0] >= 1900),
  );
  const params = new URL(calls[0][2]).searchParams;
  assert.deepEqual(
    ["day", "block", "keyword"].map((k) => params.get(k)),
    ["1", "ア", "Demo"],
  );
  await button("预缓存社团资料").click();
  await page.waitForFunction(() => window.calls.length === 4);
  await button("停止").click();
  await page.getByText(/已停止。此前完成的操作已保留。/).waitFor();
  await page.getByText("本机已有 3 个官网社团").waitFor();
  await page.reload();
  await directory.waitFor();
  await page.context().setOffline(true);
  await directory.click();
  for (const id of ["551111", "551112", "551113"])
    await page
      .locator(".directory article")
      .getByText("Demo " + id, { exact: true })
      .waitFor();
  await page
    .locator(".directory article")
    .getByText("Demo 551112", { exact: true })
    .click();
  const detail = page.getByRole("dialog");
  await detail.getByText("社团介绍", { exact: true }).click();
  await detail.getByText("Profile 551112", { exact: true }).waitFor();
});

test("expired sessions can be reconnected and throttled pages retried without losing the scope", async (t) => {
  const page = await setup(t);
  if (!page) return;
  await page.evaluate(() => {
    window.calls = [];
    window.chrome ??= {};
    window.chrome.runtime = {
      sendMessage: async (_, message) => {
        if (message.action === "status")
          return { enabled: true, directoryPages: true };
        if (!message.input?.directory) return { status: "idle" };
        const { directoryUrl, offset } = message.input;
        window.calls.push(directoryUrl);
        if (window.calls.length === 1) return { status: "login" };
        if (window.calls.length === 3)
          return { status: "limited", retryAfter: 1 };
        const webId = String(551111 + offset);
        return {
          status: "ready",
          url: directoryUrl,
          visibleIds: [webId],
          pageSize: 1,
          more: offset === 0,
          rows: [
            {
              webId,
              name: "Demo " + webId,
              day: 1,
              space: "ア1" + webId.at(-1) + "b",
            },
          ],
        };
      },
    };
    window.dispatchEvent(new Event("cmcomp-extension"));
  });
  await page.getByRole("button", { name: "本地设置", exact: true }).click();
  await page.getByRole("tab", { name: "缓存" }).click();
  const panel = page.locator("section:has(> .precache-fields)");
  const start = panel.getByRole("button", { name: "预缓存社团资料" });
  await panel.getByRole("searchbox").fill("Demo");
  await start.click();
  await panel.getByText("请连接 Circle.ms 后重试").waitFor();
  const connect = panel.getByRole("button", { name: "连接 Circle.ms" });
  assert.ok(await connect.isVisible());
  await connect.click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "登录 Circle.ms" })
    .waitFor();
  await page.keyboard.press("Escape");
  await start.click();
  await panel.getByText(/Circle.ms 已限流.*本次已缓存 1 个社团/).waitFor();
  await panel.getByText("本机已有 1 个官网社团").waitFor();
  assert.equal(await connect.count(), 0);
  assert.ok(await start.isDisabled());
  await start.click();
  await panel
    .getByText(/社团资料已保存.*本次已缓存 2 个社团.*2 个社团的头图未存全/)
    .waitFor();
  await panel.getByText("本机已有 2 个官网社团").waitFor();
  const calls = await page.evaluate(() => window.calls);
  assert.equal(calls.length, 5);
  assert.equal(new Set(calls).size, 1);
  assert.equal(new URL(calls[0]).searchParams.get("keyword"), "Demo");
});

test("local directory exposes precached booths outside the saved Circle.ms order", async (t) => {
  const page = await setup(t);
  if (!page) return;
  const directory = page.locator("nav").getByText("社团列表");
  await directory.waitFor();
  await page.evaluate(async () => {
    const { personalApi } = await import("/src/personal.js");
    await personalApi("webcatalog", "POST", {
      directory: true,
      rows: [
        { webId: "551111", name: "Listed", day: 1, space: "ア16a" },
        { webId: "551112", name: "Precached", day: 2, space: "ア17b" },
      ],
    });
    localStorage["cmcomp.cards"] = "list";
    localStorage["cmcomp.directoryOrders"] = JSON.stringify([
      {
        url: "https://webcatalog.circle.ms/circle/list",
        ids: ["551111"],
        ends: [1],
        pageSize: 100,
      },
    ]);
  });
  await page.reload();
  await directory.waitFor();
  await page.context().setOffline(true);
  await directory.click();
  const panel = page.locator(".directory");
  const local = panel.getByRole("button", { name: "本地社团", exact: true });
  const official = panel.getByRole("button", { name: "官网目录", exact: true });
  const listed = panel.getByText("Listed", { exact: true });
  const precached = panel
    .locator("article")
    .getByText("Precached", { exact: true });
  await listed.waitFor();
  assert.equal(await precached.count(), 0);
  await local.click();
  await precached.waitFor();
  await panel.locator("input[type=search]").fill("ア17b");
  await listed.waitFor({ state: "hidden" });
  await precached.click();
  const detail = page.locator(".detail");
  await detail.getByText("Precached", { exact: true }).waitFor();
  assert.match(await detail.innerText(), /Day 2 .*ア17b/);
  await page.keyboard.press("Escape");
  await official.click();
  await listed.waitFor();
  assert.equal(await precached.count(), 0);
  await local.click();
  await precached.waitFor();
  await page.evaluate(() => {
    window.catalogRequests = [];
    window.chrome ??= {};
    window.chrome.runtime = {
      sendMessage: async (_, message) => {
        if (message.action === "status")
          return { enabled: true, directoryPages: true };
        window.catalogRequests.push(message);
        return { status: "login" };
      },
    };
  });
  await page.context().setOffline(false);
  await panel.locator(".discovery-search input").fill("Precached");
  await listed.waitFor({ state: "hidden" });
  assert.ok(await precached.isVisible());
  assert.equal(await local.getAttribute("aria-pressed"), "true");
  assert.deepEqual(await page.evaluate(() => window.catalogRequests), []);
  await official.click();
  await panel.locator(".wc-inline").waitFor();
  await local.click();
  await precached.waitFor();
  assert.equal(await panel.locator(".wc-inline").count(), 0);
});
