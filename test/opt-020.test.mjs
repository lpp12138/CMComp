import "./company-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { stops } from "../src/venueData.js";
import * as scene from "../src/mapScene.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const settings = {
  ...scene.emptyRoute,
  mode: "manual",
  start: "main",
  end: "plaza",
  via: ["missing", "mainInfo"],
};

test("route lookup and cache key use the first point with each id", () => {
  const first = { ...stops.main, name: "First", priority: true };
  const points = scene.routePoints([first], settings, false, 1);
  const index = scene.indexRoutePoints(points);
  assert.equal(index.get("main"), first);
  assert.equal(index.get("missing"), undefined);
  const key = scene.routeCacheKey(index, settings);
  const expected = [first, stops.plaza, null, stops.mainInfo].map(
    (p) => p && [p.id, p.x, p.y, p.name, p.priority],
  );
  assert.equal(key, JSON.stringify(expected));
  const route = scene.walkingRoute(index, settings, false, 1);
  assert.deepEqual(route.order, [first, stops.mainInfo, stops.plaza]);
  assert.deepEqual(scene.walkingRoute(points, settings, false, 1), route);
  assert.equal(scene.walkingRoute(index, { ...settings, end: "gone" }, false, 1), null);
});

test("many stale waypoints do not rescan all destinations", () => {
  let reads = 0;
  const destinations = Array.from({ length: 1000 }, (_, i) => ({
    get id() {
      reads++;
      return "unused" + i;
    },
  }));
  const many = {
    ...settings,
    via: Array.from({ length: 250 }, (_, i) => "missing" + i),
  };
  const { pointsById: index } = scene.indexedRoutePoints(destinations, many, false, 1);
  scene.routeCacheKey(index, many);
  const route = scene.walkingRoute(index, many, false, 1);
  assert.deepEqual(route.order, [stops.main, stops.plaza]);
  assert.ok(reads === 1000, "destination id reads = " + reads);
});

test("walk panel renders existing and stale waypoints from the shared index", async (t) => {
  // SSR has no browser storage. Avoid invoking Node's experimental getter.
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {} });
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
    else delete globalThis.localStorage;
  });
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-route020-"));
  const server = await createServer({
    cacheDir,
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(async () => {
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  });
  const { WalkPanel } = await server.ssrLoadModule("/src/Overview.jsx");
  const points = [stops.main, stops.plaza, { ...stops.mainInfo, name: "MyWaypoint", code: "X" }];
  const pointsById = scene.indexRoutePoints(points);
  points.find = () => assert.fail("unexpected linear scan");
  const html = renderToStaticMarkup(
    createElement(WalkPanel, { points, pointsById, settings, pending: [] }),
  );
  const { tr } = await server.ssrLoadModule("/src/i18n.js");
  assert.ok(html.includes(tr("位置已失效")));
  assert.match(html, /MyWaypoint/);
});
