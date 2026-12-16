import test from "node:test";
import assert from "node:assert/strict";
import {
  saveSearch,
  recentSearches,
  forgetSearch,
} from "../src/searchHistory.js";

function storage(t) {
  const entries = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => entries.get(key),
      setItem: (key, value) => entries.set(key, value),
      removeItem: (key) => entries.delete(key),
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
  return entries;
}

test("search history restores the event day, preserves block case, and forgets individual or all searches", (t) => {
  storage(t);
  saveSearch("  东 K36a ", 1);
  saveSearch("东 K36a", 2);
  saveSearch("东 k36a", 1);
  saveSearch("东 Ｋ３６ａ", 1);
  saveSearch("水 东 i29", 3);
  saveSearch("土 東イ29", 0, "C110");
  assert.deepEqual(recentSearches("C109"), [
    { query: "水 东 i29", day: 2 },
    { query: "东 Ｋ３６ａ", day: 1 },
    { query: "东 k36a", day: 1 },
    { query: "东 K36a", day: 2 },
  ]);
  forgetSearch(recentSearches()[1]);
  assert.equal(recentSearches().length, 3);
  forgetSearch();
  assert.deepEqual(recentSearches(), []);
  assert.deepEqual(recentSearches("C110"), [{ query: "土 東イ29", day: 1 }]);
});
test("recent searches are bounded and tolerate stale data", (t) => {
  const entries = storage(t);
  entries.set("cmcomp.recentSearches", "invalid");
  assert.deepEqual(recentSearches(), []);
  for (let i = 0; i < 13; i++) saveSearch("Circle " + i, 0);
  saveSearch("   ");
  saveSearch("skip", 99);
  assert.equal(recentSearches().length, 10);
  assert.equal(recentSearches()[0].query, "Circle 12");
  assert.equal(recentSearches().at(-1).query, "Circle 3");
});
