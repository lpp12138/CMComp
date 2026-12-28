import test from "node:test";
import assert from "node:assert/strict";
import {
  directoryBooths,
  directoryNeighbors,
  directorySequence,
  neighborsAt,
} from "../src/directoryNeighbors.js";

const rows = (...ids) => ids.map((id) => ({ id, name: "same" }));
test("detail uses filtered order and resolves the current booth record", () => {
  const booths = rows("a", "b", "c", "d");
  const order = ["c", "b", "d"];
  const { previous, next } = directoryNeighbors(order, "b", booths);
  assert.equal(previous, booths[2]);
  assert.equal(next, booths[3]);
  assert.equal(directoryNeighbors(order, "c", booths).previous, undefined);
  assert.equal(directoryNeighbors(order, "d", booths).next, undefined);
  assert.equal(
    directoryNeighbors(order, "c", rows("a", "c", "d")).next.id,
    "d",
  );
});

test("detail extends only the original official sequence, with no wrap or duplicate", () => {
  const booths = rows("a", "b", "c", "d");
  const order = ["c", "b"];
  const page = rows("c", "b", "b", "d", "a");
  const updated = directoryNeighbors(order, "b", booths, page);
  assert.equal(updated.next, booths[3]);
  assert.deepEqual(updated.ids, ["c", "b", "d", "a"]);
  assert.deepEqual(order, ["c", "b"]);
  const stale = directoryNeighbors(order, "b", booths, rows("a", "b", "d"));
  assert.equal(stale.next, undefined);
  assert.equal(stale.matches, false);
});

test("overlapping pages can extend the same detail sequence repeatedly", () => {
  const booths = rows("a", "b", "c", "d");
  const page = rows("a", "b", "b", "c");
  const first = directoryNeighbors(["a", "b"], "b", booths, page);
  const second = directoryNeighbors(first.ids, "c", booths, [...page, booths[3]]);
  assert.equal(second.matches, true);
  assert.equal(second.index, 2);
  assert.equal(second.next, booths[3]);
});

test("sequential details reuse both indexes and skip removed booths", () => {
  let reads = 0;
  const booths = Array.from({ length: 5000 }, (_, i) => ({
    get id() { reads++; return i; },
  }));
  const sequence = directorySequence(booths.map(b => b.id), booths);
  const byId = directoryBooths(booths.slice(1));
  reads = 0;
  for (let i = 1; i < 4999; i++) {
    const step = neighborsAt(sequence, i, byId);
    assert.equal(step.index, i);
    assert.equal(step.previous, i === 1 ? undefined : booths[i - 1]);
    assert.equal(step.next, booths[i + 1]);
  }
  assert.equal(reads, 0);
});
