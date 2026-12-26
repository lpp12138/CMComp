import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { desks, stops, hallBoxes } from "../src/venueData.js";
import { itinerary } from "../src/venueWalk.js";

test("failed walk explains avoided halls and releases only conflicting exclusions", async (t) => {
  // SSR has no browser storage. Avoid invoking Node's experimental getter.
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {} });
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
    else delete globalThis.localStorage;
  });
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-route019-"));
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
  const { tr } = await server.ssrLoadModule("/src/i18n.js");
  const a = desks.get("ア16"), b = desks.get("ア18");
  function render(start, end, avoid, closed = []) {
    let patch, action;
    const route = itinerary({ start, end, avoid, closed });
    assert.ok(route.failed);
    function capture(node) {
      if (Array.isArray(node)) return node.forEach(capture);
      if (!node?.props) return;
      if (node.type === "button" && node.props.children === "取消避开冲突场馆")
        action = node.props.onClick;
      capture(node.props.children);
    }
    function Probe() {
      const tree = WalkPanel({
        points: [start, end], route, pending: [], detail: true,
        settings: { start: start.id, end: end.id, mode: "short", via: [], closed, avoid, barriers: [] },
        update: (value) => { patch = value; },
      });
      capture(tree);
      return tree;
    }
    const html = renderToStaticMarkup(createElement(Probe));
    action?.();
    return { html, patch };
  }
  for (const [start, end] of [[a, stops.main], [stops.main, a], [a, b]]) {
    const { html, patch } = render(start, end, ["e123", "s34"]);
    assert.match(html, /路线点位于已避开的场馆/);
    assert.ok(html.split('role="alert"')[1].includes(tr(hallBoxes.e123.name)));
    assert.deepEqual(patch, { avoid: ["s34"] });
    assert.ok(itinerary({ start, end, ...patch }).metres > 0);
  }
  const other = desks.get("a10");
  assert.deepEqual(render(a, other, [a.group, other.group, "e7"]).patch, { avoid: ["e7"] });
  const blocked = render(stops.main, a, ["s34"], ["bridge-main"]);
  assert.match(blocked.html, /暂无已确认的可行路线/);
  assert.equal(blocked.patch, undefined);
});
