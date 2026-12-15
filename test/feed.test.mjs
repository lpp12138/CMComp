import test from "node:test";
import assert from "node:assert/strict";
import { appendScreen, createScrollGate, runway } from "../src/feed.js";
test("overlapping viewports keep official order and discard previous query on navigation", () => {
  const first = { url: "a", ids: ["a", "b"], more: true };
  const second = appendScreen(first, {
    url: "a",
    visibleIds: ["b", "c"],
    more: true,
  });
  assert.deepEqual(second.ids, ["a", "b", "c"]);
  assert.deepEqual(
    appendScreen(second, { url: "a", visibleIds: ["b", "c"], more: true }),
    second,
  );
  assert.deepEqual(
    appendScreen(second, { url: "b", visibleIds: ["z"], more: false }),
    { url: "b", ids: ["z"], more: false },
  );
});
test("slower reads trigger within two thirds of a screen, flings at up to 1.25 screens", () => {
  const g = createScrollGate(),
    edge = { distance: 500, more: true, busy: false };
  assert.equal(g.take(edge), 0);
  g.move(true, 900, 0);
  assert.equal(g.take(edge), 585);
  assert.equal(g.take(edge), 0);
  g.move(true, 900, 0);
  assert.equal(g.take({ ...edge, distance: 700 }), 0);
  g.move(true, 900, 5);
  assert.equal(g.take({ ...edge, distance: 700 }), 1125);
  assert.equal(runway(600, 100), 750);
});
test("one pending gesture survives busy, rechecks remaining distance, and cancels on reversal", () => {
  const g = createScrollGate(),
    edge = { distance: 20, more: true, busy: true };
  g.move(true, 800, 1);
  assert.equal(g.take(edge), 0);
  assert.ok(g.take({ ...edge, busy: false }));
  assert.equal(g.take({ ...edge, busy: false }), 0);
  g.move(true, 800, 1);
  assert.equal(g.take(edge), 0);
  assert.equal(g.take({ ...edge, busy: false, distance: 2000 }), 0);
  assert.equal(g.take({ ...edge, busy: false }), 0);
  g.move(true, 800, 1);
  g.move(false, 800);
  assert.equal(g.take({ ...edge, busy: false }), 0);
  g.move(true, 800, 1);
  assert.equal(g.take({ ...edge, busy: false, more: false }), 0);
});

test("a restarted official browser cannot leave the scrolling cursor behind the local tail", () => {
  const old = { url: "day1", ids: ["a", "b", "c", "d"], more: true };
  assert.deepEqual(
    appendScreen(old, {
      url: "day1",
      atStart: true,
      visibleIds: ["a", "b"],
      more: true,
    }).ids,
    ["a", "b"],
  );
});
