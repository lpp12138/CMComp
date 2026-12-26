import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceDirectory,
  browsePreview,
  chatScreenRows,
  directoryOffset,
} from "../src/feed.js";

const url = "https://webcatalog.circle.ms/circle/list?day=1";
function page(previous, visibleIds, more = true, watchOffset) {
  return advanceDirectory(previous, {
    url,
    visibleIds,
    pageSize: 2,
    more,
    atStart: watchOffset === 0 || !previous.ids.length,
    watchOffset,
  });
}

test("duplicate raw batches advance independently of unique circles and cached ends", () => {
  const first = page({ ids: [] }, ["a", "b"]);
  const repeated = page(first, ["a", "b"]);
  assert.deepEqual(repeated.ids, first.ids);
  assert.deepEqual(repeated.order.ends, [2]);
  assert.equal(directoryOffset(repeated, "next"), 4);
  const overlap = page(repeated, ["b", "c"]);
  assert.equal(directoryOffset(overlap, "next"), 6);
  const final = page(overlap, ["d"], false);
  assert.deepEqual(final.order.ids, ["a", "b", "c", "d"]);
  assert.deepEqual(final.order.ends, [2, 3, 4]);
  assert.equal(directoryOffset(final, "watch", "a"), 0);
  assert.equal(directoryOffset(final, "watch", "c"), 4);
  assert.equal(directoryOffset(final, "watch"), 6);
  assert.equal(page(final, ["a", "b"], true, 2), final);
  assert.equal(page(final, ["b", "c"], true, 4), final);
  const changed = page(final, ["b", "x"], true, 4);
  assert.deepEqual(changed.order.ids, ["a", "b", "x"]);
  assert.equal(directoryOffset(changed, "next"), 6);
  const preview = browsePreview([final.order], 1);
  assert.equal(directoryOffset(preview, "next"), 0);
  assert.equal(directoryOffset(page(preview, ["a", "b"]), "next"), 2);
});

test("the bridge can already have collapsed duplicates within a full page", () => {
  const first = page({ ids: [] }, ["a"]);
  assert.equal(directoryOffset(first, "next"), 2);
  const second = page(first, ["b", "c"]);
  assert.equal(page(second, ["a"], true, 0), second);
  assert.equal(directoryOffset(second, "watch", "b"), 2);
  assert.equal(directoryOffset(second, "next"), 4);
  const reset = page(second, ["x"], true, 0);
  assert.deepEqual(reset.ids, ["x"]);
  assert.equal(directoryOffset(reset, "next"), 2);
});

test("a mid-list anchor keeps the live offset of its verified prefix", () => {
  const ids = ["a", "b", "c", "d", "e"];
  const frame = advanceDirectory(
    { ids: [] },
    { url, visibleIds: ["c", "d"], pageSize: 2, more: true, atStart: false },
    { url, ids, ends: [2, 4, 5], pageSize: 2 },
  );
  assert.equal(directoryOffset(frame, "next"), 4);
  assert.equal(directoryOffset(frame, "watch", "c"), 2);
});

test("078 menu flags and post timestamps never reorder directory IDs", () => {
  const rows = ["1", "2"].map((webId) => ({
    webId,
    name: webId,
    day: 1,
    space: "ム39a",
    publishedAt: Number(webId),
  }));
  const booths = rows.map(({ webId }) => ({
    webId,
    id: webId,
    menuUrl: webId === "2" ? "menu" : "",
  }));
  for (const visibleIds of [
    ["1", "2", "1"],
    ["2", "1", "2"],
  ]) {
    const results = chatScreenRows({ visibleIds, rows }, booths, 1);
    assert.deepEqual(
      results.map((r) => r.webId),
      visibleIds.slice(0, 2),
    );
    assert.deepEqual(
      results.filter((r) => r.hasMenu).map((r) => r.webId),
      ["2"],
    );
  }
});
