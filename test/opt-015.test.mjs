import "./company-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { desks, stops } from "../src/venueData.js";
import { emptyRoute, walkingRoute } from "../src/mapScene.js";

const points = [stops.main, ...["1111", "ア16", "a10"].map((c) => desks.get(c))];
function walk(mode, accessible) {
  const route = walkingRoute(
    points,
    {
      ...emptyRoute,
      mode,
      accessible,
      via: points.slice(1, 3).map((p) => p.id),
      end: points.at(-1).id,
    },
    true,
    1,
  );
  assert.equal(route.legs.length, 3);
  if (mode === "manual") assert.deepEqual(route.order, points);
  return route.legs.flatMap((leg) => leg.edges.map((edge) => edge.kind));
}

test("step-free travel preserves manual stop order and applies to each strategy", () => {
  const hasSteps = (kind) => kind === "stairs" || kind === "escalator";
  assert.ok(walk("manual", false).some(hasSteps));
  for (const mode of ["manual", "priority", "short", "halls"]) {
    const kinds = walk(mode, true);
    assert.ok(kinds.includes("lift"), mode);
    assert.ok(!kinds.some(hasSteps), mode);
  }
  assert.ok(!walk("accessible").some(hasSteps));
});
