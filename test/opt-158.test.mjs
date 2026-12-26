import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("GitHub snapshot time follows the selected application language", async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-158-"));
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {} });
  let server;
  t.after(async () => {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
    else delete globalThis.localStorage;
    await server?.close();
    await rm(cacheDir, { recursive: true, force: true });
  });
  server = await createServer({
    cacheDir,
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  const { GitManage } = await server.ssrLoadModule("/src/GitTeam.jsx");
  const { syncLanguage } = await server.ssrLoadModule("/src/i18n.js");
  const cachedAt = Date.UTC(2026, 11, 26, 14, 5, 34);
  const connection = { client: { offline: true, cachedAt }, records: [] };
  for (const locale of ["ja-JP", "en-US", "ko-KR", "zh-TW", "zh-CN"]) {
    localStorage["cmcomp.lang"] = locale.startsWith("zh") ? locale : locale.slice(0, 2);
    syncLanguage();
    const html = renderToStaticMarkup(createElement(GitManage, { connection }));
    assert.ok(html.includes(new Date(cachedAt).toLocaleString(locale)), locale);
  }
});
