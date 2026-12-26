import { test } from "node:test";
import assert from "node:assert/strict";
import { advanceDirectory, readOrders, saveOrder } from "../src/feed.js";

const url = "https://webcatalog.circle.ms/circle/list?day=1";
const key = "orders027";
function sharedStore(t) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const store = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
}

function page(previous, visibleIds, more, address = url) {
  return advanceDirectory(previous ?? { ids: [] }, {
    url: address, visibleIds, more, atStart: !previous,
  });
}

test("a delayed writer preserves a newer matching tail and its boundaries", (t) => {
  sharedStore(t);
  const first = page(null, ["a", "b"], true);
  const delayed = page(first, ["c"], true);
  const newer = page(page(delayed, ["d", "e"], true), ["f"], false);
  saveOrder(key, { ...newer.order, url: url + "&view=web" }, newer.more);
  saveOrder(key, delayed.order, delayed.more);
  const [saved] = readOrders(key);
  assert.deepEqual(saved.ids, newer.ids);
  assert.deepEqual(saved.ends, [2, 3, 5, 6]);
  assert.equal(saved.url, url);
  assert.equal(readOrders(key).length, 1);
});

test("a conflicting page or an official end retires the shared tail", (t) => {
  sharedStore(t);
  const first = page(null, ["a"], true);
  const newer = page(first, ["b", "c"], false);
  for (const current of [page(first, ["x"], true), page(first, ["b"], false)]) {
    saveOrder(key, newer.order, newer.more);
    saveOrder(key, current.order, current.more);
    assert.deepEqual(readOrders(key), [current.order]);
  }
});

test("a matching partial list or another query cannot extend the current list", (t) => {
  sharedStore(t);
  const current = page(null, ["a"], true);
  const longer = page(current, ["b"], false);
  const search = { ...longer.order, url: url + "&keyword=q" };
  saveOrder(key, search, false);
  saveOrder(key, { ...longer.order, partial: true }, false);
  saveOrder(key, current.order, true);
  assert.deepEqual(readOrders(key), [current.order, search]);
});
