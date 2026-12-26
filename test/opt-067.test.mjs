import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { neighbor, readable } from "../src/menuQueue.js";

test("MenuReader post hint, link and queue agree for text-only menus", async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => null },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-menu067-"));
  t.after(() => rm(cacheDir, { recursive: true, force: true }));
  const server = await createServer({
    cacheDir,
    configFile: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { default: Reader } = await server.ssrLoadModule("/src/MenuReader.jsx");
  for (const [menuUrl, valid] of [
    ["https://example.org/post", true],
    ["HTTP://example.org/post", true],
    ["", false],
    ["ftp://example.org/post", false],
    ["https://", false],
    ["javascript:void(0)", false],
  ]) {
    const booth = { id: "a", day: 1, name: "Circle", menuUrl };
    const html = renderToStaticMarkup(createElement(Reader, { booths: [booth] }));
    assert.equal(readable(booth), valid, menuUrl);
    assert.equal(neighbor([{}, booth], 0, 1), valid ? 1 : undefined, menuUrl);
    assert.equal(html.includes("品书原帖"), valid, menuUrl);
    assert.equal(html.includes("可前往原帖查看品书"), valid, menuUrl);
    assert.equal(html.includes("暂未收录品书"), !valid, menuUrl);
  }
});
