import assert from "node:assert/strict";
import test from "node:test";
import { searchCirclePage } from "../src/discovery.js";

const search = (booths, options = {}, preferences = {}) =>
  searchCirclePage(
    booths,
    [],
    { preferred: true, explain: true },
    { learn: true, ...preferences },
    [],
    options,
  );

test("starring a strong recommendation keeps independent signals and stable tie order", () => {
  const target = { id: "target", author: "林", genre: "ゲーム", color: 3 };
  const booths = [
    target,
    { ...target, id: "seed", marked: true },
    { ...target, id: "next" },
    { id: "other" },
  ];
  const before = search(booths);
  assert.equal(before.rows[0].score, 14);
  target.marked = true;
  const after = search(booths, { matchedOnly: true });
  assert.equal(after.rows[0].id, "target");
  assert.equal(after.rows[0].score, 14);
  assert.deepEqual(after.rows[0].reasons, [...before.rows[0].reasons, "已星标"]);
  assert.equal(after.matchedTotal, 3);
  assert.equal(search(booths, { offset: 1 }).rows[0].id, "seed");
  const explicit = search(booths, {}, { colors: [3] }).rows[0];
  assert.equal(explicit.score, 12 + 6 + 5);
});

test("a lone star cannot teach itself and weak independent signals keep the star floor", () => {
  const seed = { id: "seed", marked: true, author: "林", genre: "ゲーム", color: 3 };
  const booths = [seed, { id: "second", author: "林" }, { id: "other" }];
  const first = search(booths);
  assert.deepEqual(first.rows[0].reasons, ["已星标"]);
  assert.equal(first.rows[0].score, 8);
  assert.equal(first.matchedTotal, 1);
  booths[1].marked = true;
  const next = search(booths, { matchedOnly: true });
  assert.equal(next.matchedTotal, 2);
  assert.deepEqual(next.rows[0].reasons, ["星标作者", "已星标"]);
  assert.equal(next.rows[0].score, 8);
});
