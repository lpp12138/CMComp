import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import {
  loadScope,
  loadScopeSummaries,
  removeScope,
  saveScope,
} from "../src/offlineScopes.js";
import {
  clearPacks,
  packKeys,
  savePack,
  setReferences,
} from "../src/offline.js";
import { updateTrip } from "../src/menuCache.js";

const team = { id: "test", event: "C109", me: { id: "one" } };
const url = (n) => "https://example.org/" + n + ".png";
const rows = Array.from({ length: 1200 }, (_, i) => ({
  id: String(i),
  name: "サークル " + i,
  thumbnailUrl: url(i),
}));

test("large offline packs list only summaries and load the selected member's snapshot on demand", async (t) => {
  const first = await saveScope(team, rows, "all");
  const second = await saveScope(team, rows.slice(0, 100), "first page");
  const getAll = t.mock.method(IDBIndex.prototype, "getAll");
  const summaries = await loadScopeSummaries(team);
  assert.equal(getAll.mock.callCount(), 0);
  assert.equal(summaries.length, 2);
  for (const summary of summaries) {
    assert.equal("booths" in summary, false);
    assert.equal(summary.count, summary.id === first ? rows.length : 100);
    assert.ok(Number.isSafeInteger(summary.savedAt));
  }
  assert.deepEqual((await loadScope(team, second)).booths, rows.slice(0, 100));
  const other = { ...team, me: { id: "another" } };
  assert.equal(await loadScope(other, first), null);
  await saveScope(team, rows.slice(-3), "all");
  assert.deepEqual((await loadScope(team, first)).booths, rows.slice(-3));
  await removeScope(team, first);
  assert.equal(await loadScope(team, first), null);
  await removeScope(team, second);
});

test("repeated pack updates avoid global ownership scans and only prune dropped, unshared URLs", async (t) => {
  await clearPacks();
  const shared = url(1),
    removed = url(2),
    other = url(3),
    added = url(4);
  const entries = (...urls) =>
    new Map(urls.map((key) => [key, new Blob([key])]));
  await savePack("a", entries(shared, removed));
  await savePack("b", entries(shared, other));
  const scan = t.mock.method(IDBObjectStore.prototype, "openCursor");
  const keys = t.mock.method(IDBObjectStore.prototype, "getAllKeys");
  const all = t.mock.method(IDBObjectStore.prototype, "getAll");
  await setReferences("a", [removed, shared], true);
  await setReferences("a", [added], false);
  assert.equal(scan.mock.callCount(), 0);
  await setReferences("a", [added], true);
  assert.equal(keys.mock.callCount(), 0);
  assert.equal(all.mock.callCount(), 0);
  assert.deepEqual(await packKeys(), [shared, other]);
  await setReferences("b", [], true);
  assert.deepEqual(await packKeys(), []);
});

test("missing images are not probed individually in the explicit pack store", async (t) => {
  await clearPacks();
  const get = IDBObjectStore.prototype.get;
  let pinnedReads = 0;
  t.mock.method(IDBObjectStore.prototype, "get", function (...args) {
    if (
      this.name === "images" &&
      this.transaction.db.name.startsWith("cmcomp-trips:")
    )
      pinnedReads++;
    return get.apply(this, args);
  });
  const targets = rows.slice(0, 100);
  const fetch = t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("test", { headers: { "Content-Type": "image/png" } }),
  );
  const run = () =>
    updateTrip(team, {
      scopeId: "scope",
      selectedBooths: targets,
      signal: new AbortController().signal,
    });
  assert.equal((await run()).size, 0);
  assert.equal((await run()).size, 0);
  assert.equal(pinnedReads, 0);
  assert.equal(fetch.mock.callCount(), targets.length);
  assert.equal((await packKeys()).length, targets.length);
});
