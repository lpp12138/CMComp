import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { observeVisibleCuts } from "../src/useVisibleCuts.js";

test("reconnecting during cut cooldown recovers a stationary partial AB card", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 100000 });
  let intersect, stop;
  t.after(() => stop?.());
  const observed = new Set();
  const mocks = {
    document: new EventTarget(),
    IntersectionObserver: class {
      constructor(callback) {
        intersect = callback;
      }
      observe(node) {
        observed.add(node);
      }
      disconnect() {
        observed.clear();
      }
    },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
  };
  for (const [key, value] of Object.entries(mocks)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() =>
      previous
        ? Object.defineProperty(globalThis, key, previous)
        : delete globalThis[key],
    );
  }
  const rows = ["ケ51ab", "ケ52a", "ケ53a"].map((space, i) => ({
    id: "reconnect-" + i,
    webId: String(800 + i),
    day: 1,
    space,
  }));
  rows[0].thumbnailUrl = "first-half";
  const nodes = rows.map(({ id }) => ({
    dataset: { cutId: id },
    isConnected: true,
  }));
  const scope = { current: { querySelectorAll: () => nodes } };
  const calls = [];
  const reload = t.mock.fn();
  async function read({ spaces, onBatch }) {
    calls.push(spaces);
    if (calls.length === 1) throw new TypeError("offline");
    onBatch();
    return { status: "ready", matched: 1, missing: 0 };
  }
  async function advance(ms) {
    t.mock.timers.tick(ms);
    await setImmediate();
  }
  stop = observeVisibleCuts(rows, reload, scope, read);
  assert.deepEqual([...observed], nodes);
  intersect(nodes.map((target) => ({ target, isIntersecting: true })));
  await advance(240);
  assert.deepEqual(calls, [["ケ51ab", "ケ52a", "ケ53a"]]);
  // canBrowse unmounts the observer offline. Another view fills one cut.
  stop();
  stop = undefined;
  await advance(5000);
  const refreshed = rows.map((row, i) =>
    i === 2 ? { ...row, thumbnailUrl: "cached" } : row,
  );
  stop = observeVisibleCuts(refreshed, reload, scope, read);
  assert.deepEqual([...observed], nodes.slice(0, 2));
  intersect([
    { target: nodes[0], isIntersecting: true },
    { target: nodes[1], isIntersecting: false },
  ]);
  await advance(240);
  await advance(24759);
  assert.equal(calls.length, 1);
  await advance(1);
  await advance(240);
  assert.deepEqual(calls.slice(1), [["ケ51ab"]]);
  assert.equal(reload.mock.callCount(), 1);
});
