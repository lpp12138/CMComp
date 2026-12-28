import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { observeVisibleCuts } from "../src/useVisibleCuts.js";

function setup(t, prefix, read) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 100000 });
  let intersect;
  const rows = ["ケ51a", "ケ52a", "ケ53a"].map((space, i) => ({
    id: prefix + i,
    webId: String(501 + i),
    day: 1,
    space,
  }));
  const nodes = rows.map(({ id }) => ({
    dataset: { cutId: id },
    isConnected: true,
  }));
  const mocks = {
    document: new EventTarget(),
    IntersectionObserver: class {
      constructor(cb) {
        intersect = cb;
      }
      observe() {}
      disconnect() {}
    },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
  };
  t.after(() => stop());
  for (const [key, value] of Object.entries(mocks)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() =>
      previous
        ? Object.defineProperty(globalThis, key, previous)
        : delete globalThis[key],
    );
  }
  const calls = [];
  const stop = observeVisibleCuts(
    rows,
    () => {},
    { current: { querySelectorAll: () => nodes } },
    async ({ spaces }) => {
      calls.push(spaces);
      return read(calls.length);
    },
  );
  return {
    calls,
    rows,
    stop,
    show(...indices) {
      intersect(
        nodes.map((target, i) => ({
          target,
          isIntersecting: indices.includes(i),
        })),
      );
    },
    async advance(ms) {
      t.mock.timers.tick(ms);
      await setImmediate();
    },
  };
}

test("stationary missing cuts get only three automatic retries at one, three and eight seconds", async (t) => {
  const { calls, show, advance } = setup(t, "backoff", (attempt) => {
    if (attempt === 1) throw Error("offline");
    return { status: "ready", missing: 1 };
  });
  show(0);
  await advance(240);
  await advance(999);
  assert.equal(calls.length, 1);
  await advance(1);
  assert.equal(calls.length, 2);
  await advance(2999);
  assert.equal(calls.length, 2);
  await advance(1);
  assert.equal(calls.length, 3);
  await advance(7999);
  assert.equal(calls.length, 3);
  await advance(1);
  assert.equal(calls.length, 4);
  for (let i = 0; i < 4; i++) await advance(300000);
  assert.equal(calls.length, 4);
});

test("retry skips offscreen, newly filled and successful cuts", async (t) => {
  const { calls, rows, show, advance } = setup(t, "retry", (attempt) => ({
    status: "ready",
    missing: attempt === 1 ? 3 : 0,
  }));
  show(0, 1, 2);
  await advance(240);
  show(0, 1);
  await advance(240);
  rows[1].thumbnailUrl = "filled";
  await advance(760);
  await advance(120000);
  assert.deepEqual(calls, [["ケ51a", "ケ52a", "ケ53a"], ["ケ51a"]]);
});

test("hidden tab pauses retries and observer teardown cancels them", async (t) => {
  const { calls, show, advance, stop } = setup(t, "pause", () => {
    throw Error("offline");
  });
  show(0);
  await advance(240);
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  await advance(45000);
  assert.equal(calls.length, 1);
  document.hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  await advance(240);
  assert.equal(calls.length, 2);
  stop();
  await advance(120000);
  assert.equal(calls.length, 2);
});

test("newly visible cuts retain independent deadlines", async (t) => {
  const { calls, show, advance } = setup(t, "stagger", (attempt) => ({
    status: "ready",
    missing: attempt <= 2 ? 1 : 0,
  }));
  show(0);
  await advance(240);
  await advance(260);
  show(0, 1);
  await advance(240);
  await advance(500);
  assert.deepEqual(calls, [["ケ51a"], ["ケ52a"], ["ケ51a"]]);
  await advance(500);
  await advance(60000);
  assert.deepEqual(calls.slice(3), [["ケ52a"]]);
});
