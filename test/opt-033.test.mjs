import assert from "node:assert/strict";
import test from "node:test";

// Event selection is fixed at module load for the lifetime of a tab.
const location = Object.getOwnPropertyDescriptor(globalThis, "location");
globalThis.location = { search: "?event=C110" };
const { boothTargets, boothAlternatives, queryForTarget } =
  await import("../src/boothSearch.js");
const { boothQuery } = await import("../src/discovery.js");
if (location) Object.defineProperty(globalThis, "location", location);
else delete globalThis.location;

test("C110 enumerates only the two scheduled days for exact and alternate booths", () => {
  const desk = boothQuery("东 K36a");
  assert.deepEqual(
    boothTargets(desk).map((t) => t.day),
    [1, 2],
  );
  assert.deepEqual(boothTargets(desk, 3), []);
  assert.deepEqual(
    boothAlternatives(boothQuery("東イ29b")).map((t) => t.day),
    [1, 2],
  );
});

test("C110 printed weekdays round trip through the active event parser", () => {
  const desk = boothQuery("东 K36a");
  for (const [day, weekday] of [
    [1, "土"],
    [2, "日"],
  ]) {
    const targets = boothTargets(desk, day);
    const query = queryForTarget(targets[0]);
    assert.equal(query, `${day}日目(${weekday})東7「K」36a`);
    assert.deepEqual(boothTargets(boothQuery(query)), targets);
  }
});
