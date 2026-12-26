import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("CirclePanel gates login and directory search on extension capabilities", async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-174-"));
  const server = await createServer({
    cacheDir,
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(async () => {
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  });
  const { CirclePanel } = await server.ssrLoadModule("/src/Buyer.jsx");
  const tools = await server.ssrLoadModule("/src/browserTools.js");
  let status = { enabled: true };
  const oldChrome = Object.getOwnPropertyDescriptor(globalThis, "chrome");
  t.after(() => {
    if (oldChrome) Object.defineProperty(globalThis, "chrome", oldChrome);
    else delete globalThis.chrome;
  });
  globalThis.chrome = {
    runtime: { sendMessage: async () => status },
  };
  const render = (extension) =>
    renderToStaticMarkup(
      createElement(CirclePanel, {
        t: { event: "C109" },
        extension,
        onSearch() {},
      }),
    );
  const pending = render(undefined);
  assert.doesNotMatch(
    pending,
    /登录 Circle\.ms|连接 Circle\.ms|社团浏览器|1\.3\.4/,
  );
  const failed = render({ probeError: "CMComp test error" });
  assert.match(failed, /CMComp test error/);
  assert.match(failed, /重试/);
  assert.doesNotMatch(failed, /1\.3\.4|社团浏览器/);
  const legacy = render(await tools.probeExtensionStatus());
  assert.match(legacy, /1\.3\.4/);
  assert.doesNotMatch(
    legacy,
    /登录 Circle\.ms|连接 Circle\.ms|社团浏览器|已连接浏览器扩展/,
  );
  assert.match(legacy, /断开扩展/);
  assert.match(legacy, /CMComp-X\.zip/);
  status = { enabled: false, directoryPages: false };
  const outdated = render(await tools.probeExtensionStatus());
  assert.match(outdated, /1\.3\.4/);
  assert.doesNotMatch(outdated, /断开扩展|连接 Circle\.ms/);
  status = { enabled: true, directoryPages: true };
  const ready = render(await tools.probeExtensionStatus());
  assert.match(ready, /登录 Circle\.ms/);
  assert.match(ready, /社团浏览器/);
  assert.match(ready, /断开扩展/);
  for (const state of [null, { enabled: false, directoryPages: true }]) {
    const html = render(state);
    assert.match(html, /连接 Circle\.ms/);
    assert.doesNotMatch(html, /社团浏览器|1\.3\.4|断开扩展/);
  }
});
