import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { observeVisibleCuts } from "../src/useVisibleCuts.js";

function setup(t, prefix) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 100000 });
  let intersect;
  const observed = [],
    calls = [],
    reload = t.mock.fn();
  const booths = [1, 1, 1, 2, 2].map((day, i) => ({
    id: prefix + i,
    webId: String(100 + i),
    day,
    space: "ケ" + (50 + i) + "a",
    thumbnailUrl: i === 4 ? "cached" : undefined,
  }));
  const nodes = booths.map(({ id }) => ({
    dataset: { cutId: id },
    isConnected: true,
  }));
  const mocks = {
    document: new EventTarget(),
    IntersectionObserver: class {
      constructor(cb) {
        intersect = cb;
      }
      observe(node) {
        observed.push(node);
      }
      disconnect() {}
    },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
  };
  t.after(() => dispose());
  for (const [key, value] of Object.entries(mocks)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() =>
      original
        ? Object.defineProperty(globalThis, key, original)
        : delete globalThis[key],
    );
  }
  const dispose = observeVisibleCuts(
    booths,
    reload,
    { current: { querySelectorAll: () => nodes } },
    (opts) =>
      new Promise((resolve) =>
        calls.push({ ...opts, finish: () => resolve({ status: "ready" }) }),
      ),
  );
  assert.deepEqual(observed, nodes.slice(0, 4));
  function show(...indices) {
    intersect(
      observed.map((target, i) => ({
        target,
        isIntersecting: indices.includes(i),
      })),
    );
  }
  return { calls, reload, show, dispose, tick: (ms) => t.mock.timers.tick(ms) };
}

test("fast scrolling skips transient cards and a new day can start before the old request settles", async (t) => {
  const { calls, reload, show, tick } = setup(t, "scroll");
  show(0);
  tick(240);
  show(1);
  tick(150);
  show(2);
  tick(150);
  show(3);
  tick(239);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].signal.aborted, false);
  tick(1);
  assert.equal(calls[0].signal.aborted, true);
  assert.deepEqual(
    calls.map((c) => [c.day, c.spaces]),
    [
      [1, ["ケ50a"]],
      [2, ["ケ53a"]],
    ],
  );
  calls[0].onBatch();
  calls[0].finish();
  await setImmediate();
  assert.equal(reload.mock.callCount(), 0);
  calls[1].onBatch();
  calls[1].finish();
  await setImmediate();
  assert.equal(reload.mock.callCount(), 1);
  show(0);
  tick(240);
  assert.equal(calls.length, 3);
  calls[2].finish();
  await setImmediate();
});

test("overlapping cards reuse the pending read and cleanup cancels the next batch", async (t) => {
  const { calls, show, tick, dispose, reload } = setup(t, "overlap");
  show(0);
  tick(240);
  show(0, 1);
  tick(240);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].signal.aborted, false);
  calls[0].finish();
  await setImmediate();
  tick(240);
  assert.deepEqual(calls[1].spaces, ["ケ51a"]);
  dispose();
  assert.equal(calls[1].signal.aborted, true);
  calls[1].onBatch();
  calls[1].finish();
  await setImmediate();
  assert.equal(reload.mock.callCount(), 0);
});

test("a queued day is not mistaken for an already running request", async (t) => {
  const { calls, show, tick, reload } = setup(t, "days");
  show(0, 3);
  tick(240);
  calls[0].onBatch();
  show(3);
  tick(240);
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(calls[1].day, 2);
  calls[1].finish();
  calls[0].finish();
  await setImmediate();
  assert.equal(calls.length, 2);
  assert.equal(reload.mock.callCount(), 1);
});
