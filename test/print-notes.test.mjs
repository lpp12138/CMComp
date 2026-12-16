import { test } from "node:test";
import assert from "node:assert/strict";
import { createNote, moveNote, paintNotes } from "../src/printNotes.js";

test("page notes stay within the page across moves and resizes", () => {
  const note = createNote("n1");
  const moved = moveNote(note, 2, -5);
  assert.equal(moved.x + moved.w, 1);
  assert.equal(moved.y, 0);
  const resized = moveNote(moved, 3, 3, true);
  assert.equal(resized.x + resized.w, 1);
  assert.equal(resized.h, 1);
  const small = moveNote(resized, -5, -5, true);
  assert.ok(small.w > 0 && small.h > 0);
  assert.notEqual(note.x, moved.x);
});

test("blank notes do not print, multiline labels wrap inside the normalized rectangle", () => {
  const fills = [],
    lines = [];
  const ctx = {
    save() {},
    restore() {},
    setTransform() {},
    measureText: (s) => ({ width: 10 * s.length }),
    fillText: (s, x, y) => lines.push({ s, x, y }),
    fillRect: (...args) => fills.push(args),
  };
  const note = {
    ...createNote("n2"),
    text: "一二三四五六七八九十\nテスト",
    w: 0.1,
  };
  paintNotes({ width: 1000, height: 500, getContext: () => ctx }, [
    createNote("n1"),
    note,
  ]);
  assert.deepEqual(fills, [[80, 40, 100, 80]]);
  assert.equal(lines.length, 3);
  assert.equal(lines.map((l) => l.s).join(""), "一二三四五六七八九十テスト");
  assert.ok(
    lines.every(({ x, y }) => x >= 80 && x < 180 && y >= 40 && y < 120),
  );
});
