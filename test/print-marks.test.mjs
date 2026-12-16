import assert from "node:assert/strict";
import test from "node:test";
import {
  initialFilter,
  filterMarks,
  isPrintMark,
  selectMarks,
} from "../src/printMarks.js";

const data = [
  { id: "neighbor", catalog: true, color: 1 },
  { id: "custom" },
  { id: "a", catalog: true, space: "ケ54a", marked: true, color: 1 },
  {
    id: "b",
    catalog: true,
    space: "ケ54b",
    marked: true,
    color: 2,
    hasItems: true,
    progress: "bought",
  },
  { id: "c", catalog: true, hasItems: true, color: 1, progress: "queued" },
  {
    id: "d",
    catalog: true,
    team: true,
    marked: false,
    hasItems: true,
    remaining: 1,
    progress: "bought",
  },
  { id: "e", catalog: true, hasItems: true, remaining: 0, progress: "pending" },
];
const ids = (opts) =>
  filterMarks(data, { ...initialFilter, ...opts }).map((b) => b.id);
test("print filters retain context but drop marks outside the requested group", () => {
  assert.deepEqual(filterMarks(data), data);
  assert.deepEqual(
    data.filter(isPrintMark).map((b) => b.id),
    ["custom", "a", "b", "c", "d", "e"],
  );
  assert.deepEqual(ids({ group: "starred" }), ["neighbor", "a", "b"]);
  assert.deepEqual(ids({ group: "requests" }), [
    "neighbor",
    "b",
    "c",
    "d",
    "e",
  ]);
  assert.deepEqual(ids({ group: "pending" }), ["neighbor", "c", "d"]);
  assert.deepEqual(ids({ group: "team" }), ["neighbor", "d"]);
});
test("print groups intersect the union of selected colors and individual choices", () => {
  assert.deepEqual(ids({ colors: [2] }), ["neighbor", "b"]);
  assert.deepEqual(ids({ colors: [0] }), ["neighbor", "custom", "d", "e"]);
  assert.deepEqual(ids({ colors: [1, 2], group: "requests" }), [
    "neighbor",
    "b",
    "c",
  ]);
  const off = selectMarks(initialFilter, data.slice(2, 4), false);
  const on = selectMarks(off, [data[3]], true);
  assert.deepEqual(ids(off), ["neighbor", "custom", "c", "d", "e"]);
  assert.deepEqual(ids(on), ["neighbor", "custom", "b", "c", "d", "e"]);
  assert.deepEqual(initialFilter.excluded, []);
  assert.deepEqual(off.excluded, ["a", "b"]);
});
