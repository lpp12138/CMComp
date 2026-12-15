import test from "node:test";
import assert from "node:assert/strict";
import { plans, available, resolveSpace } from "../src/layout.js";
import { genreAt, genreLayer, boothGenre } from "../src/venueGenres.js";

test("C109 topic ranges cover each active half and leave empty desks unlabelled", () => {
  let split = 0;
  for (const day of [1, 2, 3]) {
    for (const { tables } of Object.values(plans)) {
      for (const t of tables) {
        const a = genreAt(day, t, "a"),
          b = genreAt(day, t, "b");
        assert.equal(Boolean(a && b), available(t, day), day + "/" + t.code);
        if (a !== b) split++;
      }
    }
  }
  assert.equal(split, 3);
  assert.equal(boothGenre({ day: 1, space: "ア39ab" }), "ブルーアーカイブ");
  assert.equal(boothGenre({ day: 3, space: "M27ab" }), "男性向");
  assert.equal(boothGenre({ day: 3, space: "J32" }), undefined);
});
test("area legend distinguishes different genres on a shared desk", () => {
  const cell = resolveSpace("ア60", 1);
  const tables = [{ cell, code: cell.code }];
  const layer = genreLayer(1, tables);
  assert.deepEqual(layer.byDesk.get(cell.code), ["刀剣乱舞", "ゲーム(その他)"]);
  assert.deepEqual(layer.legend, layer.byDesk.get(cell.code));
});
