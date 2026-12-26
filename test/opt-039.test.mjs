import test from "node:test";
import assert from "node:assert/strict";
import { directoryNeighbors } from "../src/directoryNeighbors.js";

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
