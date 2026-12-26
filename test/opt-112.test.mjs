import test from "node:test";
import assert from "node:assert/strict";
import { combined, makeTable, rowKey } from "../src/tables.js";
import { migrateProgress } from "../src/progress.js";

const booth = { id: "b", day: 1, hall: "東1", space: "A10", name: "本" };
const chosen = new Set([rowKey(booth)]);
function legacy(...buyers) {
  return {
    version: 1,
    booths: [{ ...booth }],
    items: buyers.map((buyerId, index) => ({
      id: String(index),
      boothId: booth.id,
      name: "本" + index,
      status: "claimed",
      buyerId,
    })),
  };
}
function result(table) {
  return combined("repo", "viewer", [{ login: "owner", table }]);
}

test("legacy claims show the buyer while demand remains with the list owner", () => {
  const source = legacy("buyer");
  const team = result(source);
  assert.equal(team.booths[0].progress, "queued");
  assert.equal(team.booths[0].progressBy, "buyer");
  assert.equal(team.items[0].requesterId, "owner");
  assert.deepEqual(source, legacy("buyer"));
});

test("distinct claimants survive migration, repeated saves and publication", () => {
  const source = legacy("bob", "alice", "bob", "", undefined, "ignored");
  source.items.at(-1).status = "open";
  const migrated = migrateProgress(structuredClone(source));
  assert.deepEqual(migrateProgress(structuredClone(migrated)), migrated);
  assert.ok(migrated.items.every((i) => !("buyerId" in i || "status" in i)));
  for (const table of [source, migrated, makeTable(source, chosen), makeTable(migrated, chosen)]) {
    assert.equal(result(table).booths[0].progressBy, "alice、bob");
  }
});

test("current progress and missing legacy buyer retain existing behavior", () => {
  const table = legacy("buyer");
  Object.assign(table.booths[0], { progress: "bought", progressBy: "editor" });
  assert.equal(result(table).booths[0].progressBy, "editor");
  assert.equal(result(legacy(undefined)).booths[0].progressBy, "owner");
});
