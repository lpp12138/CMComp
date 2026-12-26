import assert from "node:assert/strict";
import test from "node:test";
import { readerIndex } from "../src/menuQueue.js";

const booths = [..."abcde"].map((id) => ({ id }));

test("Unread filter keeps the cursor or takes the next unread booth", () => {
  const unread = booths.filter(({ id }) => !"cd".includes(id));
  assert.equal(readerIndex(booths, unread, "c"), 2);
  assert.equal(readerIndex(booths, unread, "b"), 1);
  assert.equal(readerIndex(booths, booths, "e"), 4);
});

test("Unread filter falls back to the closest previous booth at the end", () => {
  const unread = booths.slice(0, 2);
  assert.equal(readerIndex(booths, unread, "e"), 1);
  assert.equal(readerIndex(booths, unread, "removed"), 0);
  assert.equal(readerIndex(booths, [], "e"), 0);
});
