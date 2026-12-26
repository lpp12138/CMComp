import assert from "node:assert/strict";
import test from "node:test";
import { observeVisibleCuts } from "../src/useVisibleCuts.js";

function setup(t, prefix) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const booths = Array.from({ length: 3001 }, (_, i) => ({
    id: prefix + i,
    webId: String(i + 1),
    day: 1,
    space: "A" + i + "a",
    thumbnailUrl: i === 3000 ? "cached" : undefined,
  }));
  const observed = new Set();
  const calls = [];
  let intersect, mutate;
  const fake = {
    document: new EventTarget(),
    IntersectionObserver: class {
      constructor(cb) {
        intersect = cb;
      }
      observe(el) {
        observed.add(el);
      }
      unobserve(el) {
        observed.delete(el);
      }
      disconnect() {
        observed.clear();
      }
    },
    MutationObserver: class {
      constructor(cb) {
        mutate = cb;
      }
      observe(parent, options) {
        assert.deepEqual(options.attributeFilter, ["data-cut-id"]);
      }
      disconnect() {}
    },
  };
  t.after(() => dispose());
  for (const [key, value] of Object.entries(fake)) {
    const initial = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() =>
      initial
        ? Object.defineProperty(globalThis, key, initial)
        : delete globalThis[key],
    );
  }
  const dispose = observeVisibleCuts(
    booths,
    () => {},
    {
      current: {
        querySelectorAll: () => [],
        contains: (el) => el.isConnected,
      },
    },
    (opts) =>
      new Promise((resolve) => {
        calls.push({ ...opts, resolve });
      }),
  );
  function change(removedNodes, addedNodes) {
    for (const n of removedNodes) n.isConnected = false;
    for (const n of addedNodes) n.isConnected = true;
    mutate([{ type: "childList", removedNodes, addedNodes }]);
  }
  return {
    observed,
    calls,
    change,
    dispose,
    card: (i) => ({ nodeType: 1, dataset: { cutId: booths[i].id } }),
    show: (...cards) =>
      intersect(cards.map((target) => ({ target, isIntersecting: true }))),
    reuse(el, i) {
      el.dataset.cutId = booths[i].id;
      mutate([{ type: "attributes", target: el }]);
    },
    tick: () => t.mock.timers.tick(240),
  };
}

test("only mounted virtual cards stay observed, including never-visible overscan rows", (t) => {
  const { observed, calls, change, card, show, tick, dispose } = setup(
    t,
    "virtual",
  );
  let window = [];
  for (let i = 0; i < 3000; i += 30) {
    const next = Array.from({ length: 30 }, (_, n) => card(i + n));
    change(window, next);
    if (window.length) show(window[0]); // late event for removed overscan
    show(next[0]);
    assert.equal(observed.size, 30);
    window = next;
  }
  tick();
  assert.deepEqual(
    calls.map((call) => call.spaces),
    [["A2970a"]],
  );
  change(window, []);
  tick();
  assert.ok(calls[0].signal.aborted);
  assert.equal(observed.size, 0);
  dispose();
  show(window[0]);
  tick();
  assert.equal(calls.length, 1);
  calls[0].resolve({});
});

test("nested virtual rows support reorder, recycled IDs, and cached replacements", (t) => {
  const { observed, calls, change, card, show, tick, reuse } = setup(
    t,
    "recycle",
  );
  const first = card(0);
  const second = card(1);
  const row = {
    nodeType: 1,
    dataset: {},
    querySelectorAll: () => [first, second],
  };
  first.isConnected = second.isConnected = true;
  change([], [row]);
  show(first, second);
  change([row], [row]);
  reuse(first, 3000);
  reuse(second, 2);
  assert.deepEqual([...observed], [second]);
  show(second);
  tick();
  assert.deepEqual(
    calls.map((call) => call.spaces),
    [["A2a"]],
  );
  change([row], []);
  assert.equal(observed.size, 0);
  tick();
  assert.ok(calls[0].signal.aborted);
  calls[0].resolve({});
});
