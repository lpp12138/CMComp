import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyRoute, mapBooths, replanPending, manualStop } from "../src/mapScene.js";

function pending(...ids) {
  return ids.map((id) => ({ id }));
}

test("replanning removes purchased automatic waypoints and replaces a purchased end after reload", () => {
  const booths = ["ア14", "ア16", "ア17"].map((space) => ({
    id: space, space, day: 1, hall: "東", hasItems: true, progress: "pending",
  }));
  const plan = (settings) => ({
    ...settings, ...replanPending(settings, mapBooths(booths, true, false).pending),
  });
  const first = plan(emptyRoute);
  assert.deepEqual(first.via, ["b:ア14", "b:ア16"]);
  assert.equal(first.end, "b:ア17");
  booths[0].progress = booths[2].progress = "bought";
  const next = plan(JSON.parse(JSON.stringify(first)));
  assert.deepEqual(next.via, []);
  assert.equal(next.end, "b:ア16");
  booths[1].progress = "bought";
  assert.deepEqual(plan(next), emptyRoute);
});

test("preserve legacy manual stops and deduplicate start, end and pending", () => {
  const legacy = { start: "a", via: ["b"], end: "d" };
  const plan = replanPending(legacy, pending("a", "b", "c", "d", "c"));
  assert.deepEqual(plan.via, ["b", "c"]);
  assert.equal(plan.end, "d");
  const next = replanPending({ ...legacy, ...plan }, []);
  assert.deepEqual(next.via, ["b"]);
  assert.equal(next.end, "d");
  assert.deepEqual(next.autoStops, []);
});

test("a manually confirmed via or end survives the next replan", () => {
  let plan = { ...emptyRoute, ...replanPending(emptyRoute, pending("a", "b", "c")) };
  plan = { ...plan, ...manualStop(plan, "via", "a") };
  plan = { ...plan, ...manualStop(plan, "end", "c") };
  const next = replanPending(plan, []);
  assert.deepEqual(next.via, ["a"]);
  assert.equal(next.end, "c");
});

test("moving the start to an automatic end still allows replanning", () => {
  const plan = { ...emptyRoute, ...replanPending(emptyRoute, pending("a", "b")) };
  const moved = { ...plan, ...manualStop(plan, "start", "b") };
  const next = replanPending(moved, pending("a", "b"));
  assert.deepEqual(next.via, []);
  assert.equal(next.end, "a");
});
