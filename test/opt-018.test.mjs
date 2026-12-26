import test from "node:test";
import assert from "node:assert/strict";
import { emptyRoute, walkingRoute } from "../src/mapScene.js";
import { stops } from "../src/venueData.js";
import { routeStep } from "../src/routeStep.js";

const initial = {
  settings: {
    ...emptyRoute,
    mode: "manual",
    via: ["mainInfo", "bridge"],
    end: "e1",
    autoStops: ["mainInfo", "e1"],
  },
};
const walk = ({ settings }) =>
  walkingRoute(Object.values(stops), settings, false, 1);

test("arrival follows the walk, keeps pending automatic stops and allows undo before the final leg", () => {
  const original = structuredClone(initial);
  const first = routeStep(initial, { route: walk(initial) });
  assert.equal(first.settings.start, "mainInfo");
  assert.deepEqual(first.settings.via, ["bridge"]);
  assert.deepEqual(first.settings.autoStops, ["e1"]);
  const second = routeStep(first, { route: walk(first) });
  assert.equal(second.settings.start, "bridge");
  assert.deepEqual(second.settings.via, []);
  assert.equal(second.settings.end, "e1");
  assert.equal(routeStep(second, { route: walk(second) }), second);
  const restored = routeStep(second, { undo: true });
  assert.deepEqual(restored.settings, first.settings);
  assert.deepEqual(routeStep(first, { undo: true }).settings, original.settings);
  assert.deepEqual(initial, original);
});

test("edits invalidate arrival undo and unavailable routes cannot advance", () => {
  const first = routeStep(initial, { route: walk(initial) });
  const edited = routeStep(first, { patch: { end: "w1" } });
  assert.equal(edited.settings.end, "w1");
  assert.equal(routeStep(edited, { undo: true }), edited);
  assert.equal(routeStep(initial, { route: null }), initial);
  assert.equal(routeStep(initial, { route: { failed: true } }), initial);
});
