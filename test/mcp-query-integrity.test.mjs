import assert from "node:assert/strict";
import test from "node:test";
import { directoryHall, searchCircles } from "../src/discovery.js";

const base = { name: "猫", day: 1, space: "A12a", hall: "東１區" };
const booths = [
  { ...base, id: 1 },
  { ...base, id: 2, day: 2, description: "土曜日" },
  { ...base, id: 3, space: "け15b" },
  { ...base, id: 4, space: "け15a" },
  { ...base, id: 5, name: "犬" },
];
const ids = (query, filter = {}) =>
  searchCircles(booths, [], { query, event: "C110", ...filter }).map(
    (b) => b.id,
  );

test("weekday applies to the booth even beside a keyword", () => {
  assert.deepEqual(ids("土曜日 東A12 猫"), [1]);
  assert.deepEqual(ids("猫 土曜日 東A12", { day: 2 }), []);
  assert.deepEqual(ids("猫 土曜日 東A12", { event: "C109" }), []);
});

test("a separated block reading keeps the booth side beside a keyword", () => {
  assert.deepEqual(ids("猫 ke 15b"), [3]);
  assert.deepEqual(ids("ke 15a 猫"), [4]);
});

test("structured hall filters accept area suffixes and preserve combined halls", () => {
  assert.equal(directoryHall({ hall: "西3·4" }), "西3·4");
  assert.equal(directoryHall({ hall: "东1区" }), "东1");
  assert.deepEqual(ids("猫", { hall: "东1" }), ids("东1 猫"));
});

test("a detached side in a mixed query cannot match the word book", () => {
  const rows = ["a", "b"].map((id) => ({
    ...base,
    id,
    space: "A12" + id,
    description: "book",
  }));
  for (const query of ["猫 東 A 12 b", "東Ａ１２ Ｂ 猫", "猫 土曜日 東 A 12 b"]) {
    assert.deepEqual(
      searchCircles(rows, [], { query, event: "C110" }).map((b) => b.id),
      ["b"],
    );
  }
});
