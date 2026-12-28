import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { observeVisibleCuts } from "../src/useVisibleCuts.js";

function setup(t, prefix) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 100000 });
  let intersect, margin;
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
    innerHeight: 600,
    document: new EventTarget(),
    IntersectionObserver: class {
      constructor(cb, options) {
        margin = options.rootMargin;
        intersect = cb;
      }
      observe(node) {
        observed.push(node);
      }
      unobserve(node) {
        observed.splice(observed.indexOf(node), 1);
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
        calls.push({
          ...opts,
          finish: (result = {}) => resolve({ status: "ready", ...result }),
        }),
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
  return {
    calls,
    reload,
    show,
    dispose,
    nodes,
    booths,
    margin,
    tick: (ms) => t.mock.timers.tick(ms),
  };
}

test("fast scrolling skips transient cards and a new day can start before the old request settles", async (t) => {
  const { calls, reload, show, tick } = setup(t, "scroll");
  show(0);
  tick(240);
  show(1);
  tick(40);
  show(2);
  tick(40);
  show(3);
  tick(19);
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

test("continuous scrolling starts within 100 ms and prefers in-view cuts over nearby desks", async (t) => {
  const { calls, show, tick, nodes, margin } = setup(t, "continuous");
  assert.equal(margin, "600px 0px");
  nodes[0].getBoundingClientRect = () => ({ top: -300, bottom: -200 });
  nodes[1].getBoundingClientRect = () => ({ top: 700, bottom: 800 });
  nodes[2].getBoundingClientRect = () => ({ top: 200, bottom: 300 });
  show(0);
  tick(45);
  show(0, 1);
  tick(45);
  show(0, 1, 2);
  tick(10);
  assert.deepEqual(calls[0].spaces, ["ケ52a", "ケ51a", "ケ50a"]);
  assert.equal(calls[0].visibleCuts, true);
  assert.equal(calls[0].cutRetry, false);
  assert.equal(nodes[2].dataset.cutState, "loading");
  calls[0].finish({ missing: 1, missingSpaces: ["ケ52"] });
  await setImmediate();
  assert.equal(nodes[2].dataset.cutState, "retry");
  tick(999);
  assert.equal(calls.length, 1);
  tick(1);
  assert.deepEqual(calls[1].spaces, ["ケ52a"]);
  assert.equal(calls[1].cutRetry, true);
  calls[1].finish();
  await setImmediate();
});

test("incremental saves and appended rows keep remaining targets in flight", async (t) => {
  const { calls, reload, show, tick, nodes, booths, dispose } = setup(
    t,
    "incremental",
  );
  show(0, 1);
  tick(100);
  const first = { matched: 1 };
  await calls[0].onBatch(first);
  assert.deepEqual(reload.mock.calls[0].arguments, [first]);
  const updated = booths.map((b, i) =>
    i === 0 ? { ...b, thumbnailUrl: "cached" } : b,
  );
  dispose.update([...updated, { ...booths[2], id: "other" }]);
  tick(100);
  assert.equal(nodes[0].dataset.cutState, undefined);
  assert.equal(nodes[1].dataset.cutState, "loading");
  assert.equal(calls[0].signal.aborted, false);
  assert.equal(calls.length, 1);
  await calls[0].onBatch({ matched: 1 });
  calls[0].finish();
  await setImmediate();
  tick(100);
  assert.equal(reload.mock.callCount(), 2);
  assert.equal(calls.length, 1);
});

test("lost login does not poll a missing cut", async (t) => {
  const { calls, show, tick, nodes } = setup(t, "login");
  show(0, 3);
  tick(100);
  calls[0].finish({ status: "login" });
  await setImmediate();
  assert.equal(nodes[0].dataset.cutState, "unavailable");
  assert.equal(nodes[3].dataset.cutState, "unavailable");
  tick(300000);
  assert.equal(calls.length, 1);
});

test("rate limits hold new desks as well as prior failures until the server deadline", async (t) => {
  const { calls, show, tick, nodes } = setup(t, "limited");
  show(0);
  tick(100);
  calls[0].finish({
    status: "limited",
    message: "Circle.ms 已限流，请在 45 秒后再试",
  });
  await setImmediate();
  assert.equal(nodes[0].dataset.cutState, "limited");
  show(0, 1);
  tick(100);
  await setImmediate();
  assert.equal(nodes[1].dataset.cutState, "limited");
  tick(44899);
  assert.equal(calls.length, 1);
  tick(1);
  assert.deepEqual(calls[1].spaces, ["ケ50a", "ケ51a"]);
  calls[1].finish();
  await setImmediate();
});

test("a due repair cannot push new cards into slow mode or block the next screen", async (t) => {
  const { calls, show, tick, reload } = setup(t, "slow");
  show(0);
  tick(100);
  calls[0].finish({ missing: 1, missingSpaces: ["ケ50"] });
  await setImmediate();
  tick(900);
  show(0, 1);
  tick(100);
  assert.deepEqual(calls[1].spaces, ["ケ51a"]);
  assert.equal(calls[1].cutRetry, false);
  calls[1].finish();
  await setImmediate();
  assert.deepEqual(calls[2].spaces, ["ケ50a"]);
  assert.equal(calls[2].cutRetry, true);
  show(0, 1, 2);
  tick(100);
  assert.equal(calls[2].signal.aborted, true);
  assert.deepEqual(calls[3].spaces, ["ケ52a"]);
  assert.equal(calls[3].cutRetry, false);
  const patch = {
    matched: 1,
    cutUpdates: [{ id: "slow0", thumbnailUrl: "saved" }],
  };
  await calls[2].onBatch(patch);
  calls[2].finish();
  await setImmediate();
  assert.deepEqual(reload.mock.calls[0].arguments, [patch]);
  assert.equal(calls[3].signal.aborted, false);
});

test("a partly overlapping batch can skip distant jobs without cooling those desks", async (t) => {
  const { calls, show, tick, booths } = setup(t, "skip");
  show(0, 1);
  tick(100);
  assert.equal(calls[0].isCurrent(booths[0]), true);
  show(1);
  tick(100);
  assert.equal(calls[0].signal.aborted, false);
  assert.equal(calls[0].isCurrent(booths[0]), false);
  assert.equal(calls[0].isCurrent(booths[1]), true);
  calls[0].finish({ missing: 1, missingSpaces: ["ケ50"] });
  await setImmediate();
  show(0, 1);
  tick(100);
  assert.deepEqual(calls[1].spaces, ["ケ50a"]);
  assert.equal(calls[1].cutRetry, false);
});

test("transient idle recovers in fast mode, a user-closed reader stays paused", async (t) => {
  const { calls, show, tick, nodes } = setup(t, "idle");
  show(0);
  tick(100);
  calls[0].finish({ status: "idle", missingSpaces: ["ケ50"] });
  await setImmediate();
  assert.equal(nodes[0].dataset.cutState, "retry");
  tick(1000);
  assert.equal(calls[1].cutRetry, false);
  calls[1].finish({ status: "paused", missingSpaces: ["ケ50"] });
  await setImmediate();
  assert.equal(nodes[0].dataset.cutState, "unavailable");
  tick(120000);
  assert.equal(calls.length, 2);
});

test("exhausted cards leave pending state and can start over on a later visit", async (t) => {
  const { calls, show, tick, nodes } = setup(t, "revisit");
  show(0);
  for (const delay of [100, 1000, 3000, 8000]) {
    tick(delay);
    assert.equal(nodes[0].dataset.cutState, "loading");
    calls.at(-1).finish({ missingSpaces: ["ケ50"] });
    await setImmediate();
  }
  assert.equal(nodes[0].dataset.cutState, "unavailable");
  show();
  tick(30000);
  await setImmediate();
  assert.equal(calls.length, 4);
  show(0);
  tick(100);
  assert.equal(calls[4].cutRetry, false);
  assert.equal(nodes[0].dataset.cutState, "loading");
});
