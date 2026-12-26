import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("walk panel labels distance ordering as estimated and renders each waypoint as its own target", async (t) => {
  // SSR has no browser storage. Avoid invoking Node's experimental getter.
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {} });
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
    else delete globalThis.localStorage;
  });
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-route016-"));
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
  const { WalkPanel } = await server.ssrLoadModule("/src/Overview.jsx");
  const points = ["A", "LongWaypointName".repeat(4), "B"].map((name) => ({
    name,
    id: name,
    code: name,
  }));
  const [a, via, b] = points;
  const html = renderToStaticMarkup(
    createElement(WalkPanel, {
      points,
      pending: [],
      settings: {
        start: a.id,
        end: b.id,
        mode: "short",
        via: [],
        closed: [],
        avoid: [],
        barriers: [],
      },
      route: {
        metres: 12,
        order: [a, b],
        legs: [{ a, b, metres: 12, edges: [{ b: via }, { b }] }],
      },
    }),
  );
  assert.match(html, /<option value="short" selected="">按估算距离排序<\/option>/);
  assert.deepEqual(
    Array.from(html.matchAll(/<button class="atlas-leg-step">([^<]+)<\/button>/g), (match) => match[1]),
    [a.name, via.name],
  );
});
