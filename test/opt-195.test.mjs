import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";

// vite build --manifest --outDir /tmp/chat-build
// CHAT_BUILD=/tmp/chat-build node --test test/opt-195.test.mjs
test("assistant is fetched on first open and reused after close", async (t) => {
  const dir = process.env.CHAT_BUILD;
  if (!dir) return t.skip("Provide a fresh CHAT_BUILD with --manifest");
  const manifest = JSON.parse(readFileSync(join(dir, ".vite/manifest.json")));
  const panel = manifest["src/AgentChat.jsx"];
  const engine = manifest["src/agentChat.js"];
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch(
    existsSync(chromium.executablePath()) ? {} : { channel: "chrome" },
  );
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(12000);
  const requests = [];
  const origin = "http://localhost:45951/";
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (!url.startsWith(origin)) return route.abort();
    const path = new URL(url).pathname.slice(1) || "index.html";
    if (!existsSync(join(dir, path))) return route.abort();
    requests.push(path);
    return route.fulfill({ path: join(dir, path) });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "onLine", { value: false });
  });
  await page.goto(origin);
  const launcher = page.locator(".ac-launch");
  await launcher.waitFor();
  assert.equal(
    await launcher.evaluate((el) => getComputedStyle(el).position),
    "fixed",
  );
  const initial = [...new Set(requests)].filter((p) => /\.(js|css)$/.test(p));
  const bytes = (files) =>
    files.reduce(
      (total, file) => total + gzipSync(readFileSync(join(dir, file))).length,
      0,
    );
  t.diagnostic("initial JS + CSS gzip bytes " + bytes(initial));
  assert.ok(!initial.includes(panel?.file));
  assert.ok(!initial.includes(engine?.file));
  const elapsed = await page.evaluate(async () => {
    const start = performance.now();
    document.querySelector(".ac-launch").click();
    while (!document.querySelector(".ac-panel")) {
      await new Promise(requestAnimationFrame);
      if (performance.now() - start > 10000) throw Error("panel timed out");
    }
    return performance.now() - start;
  });
  t.diagnostic("first open ms " + elapsed.toFixed(1));
  await page.locator(".ac-head button").last().click();
  await launcher.click();
  await page.locator(".ac-panel").waitFor();
  for (const entry of [panel, engine]) {
    assert.ok(entry?.isDynamicEntry);
    assert.equal(requests.filter((file) => file === entry.file).length, 1);
  }

  // A stale deployment can leave an open page with a missing assistant chunk.
  await page.route(origin + panel.file, (route) => route.abort());
  await page.reload();
  await launcher.click();
  await page.locator(".toast").filter({ hasText: "助手加载失败" }).waitFor();
  assert.equal(await launcher.getAttribute("aria-busy"), "false");
  assert.ok(await page.locator("main").isVisible());
});
