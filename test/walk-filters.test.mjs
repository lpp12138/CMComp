import { retainChecklist } from "../src/useDeskPreview.js";
import assert from "node:assert/strict";
import test from "node:test";
import { mapBooths, indexedRoutePoints } from "../src/mapScene.js";
import { filterMarks, isPrintMark, selectMarks } from "../src/printMarks.js";
import {
  filterWalkBooths,
  hasWalkFilter,
  initialWalkFilter,
  isPending,
  walkCandidates,
} from "../src/walkFilters.js";

const booths = [
  { id: "neighbor", catalog: true, circleNote: "memo", imageUrl: "cover" },
  { id: "custom", note: "memo" },
  { id: "star", marked: true, catalog: true, color: 1, menuUrl: "menu" },
  {
    id: "a",
    catalog: true,
    space: "ケ54a",
    color: 2,
    hasItems: true,
    remaining: 1,
    progress: "bought",
  },
  {
    id: "b",
    catalog: true,
    space: "ケ54b",
    hasItems: true,
    remaining: 0,
    progress: "pending",
    team: true,
  },
];

const ids = (patch) =>
  filterWalkBooths(booths, { ...initialWalkFilter, ...patch }).map((b) => b.id);

test("map group and color selections match export marks without catalog context", () => {
  for (const group of ["all", "starred", "requests", "pending", "team"]) {
    for (const colors of [[], [0], [2], [0, 2], [1, 2]]) {
      const filter = { group, colors, excluded: ["star"] };
      if (group === "all" && !colors.length) continue;
      assert.deepEqual(
        filterWalkBooths(booths, filter),
        filterMarks(booths, filter).filter(isPrintMark),
      );
    }
  }
  assert.deepEqual(ids({ colors: [0] }), ["custom", "b"]);
  assert.deepEqual(ids({ group: "requests", colors: [2, 0] }), ["a", "b"]);
});

test("pending and complete use remaining quantities over booth progress", () => {
  assert.deepEqual(ids({ group: "pending" }), ["a"]);
  assert.deepEqual(ids({ group: "complete" }), ["b"]);
  assert.equal(isPending({ hasItems: true, progress: "queued" }), true);
  assert.equal(isPending({ hasItems: true, progress: "bought" }), false);
  assert.equal(isPending({ hasItems: false, remaining: 1 }), false);
});

test("the todo layer and automatic route agree while all manual destinations remain", () => {
  const rows = booths.slice(3).map((b) => ({ ...b, day: 1, hall: "東" }));
  for (const todo of [true, false]) {
    const { marked, pending, destinations } = mapBooths(rows, true, todo);
    assert.deepEqual(
      pending.map((p) => p.id),
      ["b:a"],
    );
    assert.deepEqual(
      destinations.map((p) => p.id),
      ["b:a", "b:b"],
    );
    assert.deepEqual([...marked.values()].flat(), todo ? [rows[0]] : rows);
  }
});

test("the star shortcut intersects the active group and colors", () => {
  assert.equal(hasWalkFilter({ ...initialWalkFilter, starred: true }), true);
  assert.deepEqual(ids({ group: "menu", starred: true }), ["star"]);
  assert.deepEqual(ids({ group: "menu", starred: true, colors: [0] }), []);
  assert.deepEqual(ids({ group: "requests", starred: true }), []);
});

test("menu and note can find plain catalog entries until a mark color is chosen", () => {
  assert.deepEqual(ids({ group: "menu" }), ["neighbor", "star"]);
  assert.deepEqual(ids({ group: "note" }), ["neighbor", "custom"]);
  assert.deepEqual(ids({ group: "note", colors: [0] }), ["custom"]);
});

test("unchecking one half of a desk preserves both choices in the picker", () => {
  assert.equal(filterWalkBooths(booths), booths);
  assert.equal(hasWalkFilter(initialWalkFilter), false);
  const off = selectMarks(initialWalkFilter, [booths[3]], false);
  assert.equal(hasWalkFilter(off), true);
  assert.equal(walkCandidates(booths, off), booths);
  assert.deepEqual(ids(off), ["neighbor", "custom", "star", "b"]);
  assert.deepEqual(ids({ ...off, group: "requests" }), ["b"]);
  assert.deepEqual(selectMarks(off, [booths[3]], true), initialWalkFilter);
});

test("finishing a filtered stop keeps the route usable without restoring search results", () => {
  const catalog = booths.slice(3).map((b) => ({ ...b, day: 1, hall: "東" }));
  const { destinations } = mapBooths(catalog.filter(isPending), true, false);
  const settings = { start: "main", via: ["b:b"], end: "b:a" };
  const { points, pointsById } = indexedRoutePoints(
    destinations,
    settings,
    true,
    1,
    null,
    catalog,
  );
  assert.equal(
    points.some((p) => p.id === "b:b"),
    false,
  );
  assert.equal(pointsById.get("b:b").code, "ケ54");
  assert.equal(
    indexedRoutePoints([], settings, true, 2, null, catalog).pointsById.has(
      "b:b",
    ),
    false,
  );
});

test("a filtered checklist keeps live quantities and discards deleted or moved entries", () => {
  const [a, b] = booths.slice(3);
  const current = { ...a, remaining: 0 };
  const slots = [a, b].map(({ id, space }) => ({ id, space }));
  assert.deepEqual(retainChecklist([b], slots, [b, current]), [current, b]);
  assert.deepEqual(retainChecklist([b], slots, [b]), [b]);
  assert.deepEqual(retainChecklist([b], slots, [{ ...a, space: b.space }, b]), [
    b,
  ]);
  assert.deepEqual(retainChecklist([b], slots, [{ ...a, hall: "东2" }, b]), [
    b,
  ]);
});
