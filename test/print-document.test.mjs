import test from "node:test";
import assert from "node:assert/strict";
import { editDeck, history, resizePage } from "../src/printDocument.js";
import { pageRects } from "../src/printPlan.js";

test("per-page settings survive insert, reorder and undo without editing the original", () => {
  const page = { id: 1, layers: { names: true }, notes: [] };
  const deck = { pages: [page], active: 0 };
  assert.equal(editDeck(deck, { type: "delete" }), deck);
  let state = { present: deck, past: [], future: [] };
  const run = (type, data) => {
    state = history(state, { type, ...data });
  };
  run("insert", { pages: [{ ...page, id: 2 }] });
  run("patch", { diff: { layers: { names: false } } });
  for (let x = 1; x <= 3; x++)
    run("patch", { diff: { notes: [{ x }] }, group: "notes", time: x * 100 });
  run("move", { from: 1, to: 0 });
  assert.equal(state.present.pages[1], page);
  assert.equal(state.present.pages[0].layers.names, false);
  run("undo");
  run("undo");
  assert.deepEqual(state.present.pages[1].notes, []);
  run("redo");
  assert.deepEqual(state.present.pages[1].notes, [{ x: 3 }]);
  run("delete");
  assert.deepEqual(state.present, deck);
  assert.equal(state.future.length, 0);
});

test("page splits read left-to-right and keep the original crop centered on resize", () => {
  const rect = { x: 10, y: 20, w: 80, h: 60 };
  const pieces = pageRects({ rect, grid: { cols: 2, rows: 2 } });
  assert.deepEqual(
    pieces.map((p) => [p.x, p.y]),
    [
      [10, 20],
      [50, 20],
      [10, 50],
      [50, 50],
    ],
  );
  const p = resizePage(pieces[2], 0.5);
  assert.deepEqual(p, { x: 10, y: 25, w: 40, h: 80 });
});
