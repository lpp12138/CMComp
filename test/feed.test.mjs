import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceDirectory,
  directoryOffset,
  appendScreen,
  browseDay,
  browsePreview,
  createScrollGate,
  runway,
} from "../src/feed.js";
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
test("ordinary scrolling buffers two screens and fast flings at most six", () => {
  const g = createScrollGate(),
    edge = { distance: 1750, more: true, busy: false };
  assert.equal(g.take(edge), 0);
  g.move(true, 900, 0);
  assert.equal(g.take(edge), 1800);
  assert.equal(g.take(edge), 0);
  g.move(true, 900, 0);
  assert.equal(g.take({ ...edge, distance: 2000 }), 0);
  g.move(true, 900, 5);
  assert.equal(g.take({ ...edge, distance: 5000 }), 5400);
  assert.equal(runway(600, 100), 3600);
  assert.equal(runway(600, 2, 100), 2400);
});
test("a slow page increases lead, fast responses recover, Save-Data only pages at the edge", () => {
  const g = createScrollGate();
  function check(distance, saveData = false) {
    g.move(true, 800, 1);
    return g.take({ distance, more: true, busy: false, saveData });
  }
  assert.equal(check(2500), 0);
  g.loaded(4000);
  assert.ok(check(2500) > 2500);
  assert.equal(check(150, true), 0);
  assert.equal(check(0, true), 1);
  g.loaded(250);
  assert.equal(check(2500), 0);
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
  assert.equal(g.take({ ...edge, busy: false, distance: 3000 }), 0);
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

test("a matching restart keeps later screens, changed order and end invalidate stale positions", () => {
  const screen = (prev, visibleIds, atStart, more = true) =>
    advanceDirectory(prev, { url: "list", visibleIds, atStart, more });
  const first = screen({ ids: [] }, ["a", "b"], true);
  const second = screen(first, ["b", "c", "d"], false);
  const last = screen(second, ["d", "e"], false, false);
  assert.deepEqual(last.order.ends, [2, 4, 5]);
  const cold = { url: "list", order: last.order, through: 2, ids: [] };
  const resumed = screen(cold, ["a", "b"], true);
  assert.deepEqual(resumed.order, last.order);
  assert.equal(resumed.through, 2);
  const changed = screen(resumed, ["b", "x", "d"], false);
  assert.deepEqual(changed.order.ids, ["a", "b", "x", "d"]);
  assert.deepEqual(screen(cold, ["b", "a"], true).order.ids, ["b", "a"]);
  assert.deepEqual(screen(cold, ["a", "b"], true, false).order.ids, ["a", "b"]);
  const middle = screen(cold, ["b", "c", "d"], false);
  assert.deepEqual(middle.order, last.order);
  assert.equal(middle.through, 2);
  assert.equal(screen(middle, ["b", "c", "d"], false).through, 2);
  assert.equal(screen(cold, ["u", "v"], false).order.partial, true);
  assert.deepEqual(
    advanceDirectory(last, { url: "another", visibleIds: ["z"], atStart: true })
      .order.ids,
    ["z"],
  );
});

test("day previews respect full-list scope and ignore partial and unrelated orders", () => {
  const url = "https://webcatalog.circle.ms/circle/list";
  const order = {
    url: url + "?view=web&day=2",
    ids: ["a", "b", "c"],
    ends: [1, 3],
  };
  const orders = [
    { ...order, url: url + "?day=1&block=A" },
    { ...order, url: url + "?day=1&keyword=test" },
    { ...order, url: url + "?day=1&sort=2" },
    { ...order, url: url + "?day=1", partial: true },
    order,
    { ...order, url },
  ];
  assert.equal(browsePreview(orders).order, order);
  assert.equal(browsePreview(orders, 1).order, undefined);
  assert.equal(browsePreview(orders, 0).url, url);
  assert.equal(browsePreview(orders, 2).through, 1);
  assert.equal(browseDay(url + "/?day=3&view=web"), 3);
  const cold = browsePreview(orders, 2);
  const empty = {
    url: url + "?day=2&view=web",
    status: "empty",
    visibleIds: [],
    more: false,
  };
  assert.equal(advanceDirectory(cold, empty), cold);
  const ready = advanceDirectory(cold, {
    ...empty,
    status: "ready",
    visibleIds: ["a"],
    more: true,
    atStart: true,
  });
  assert.deepEqual(ready.order.ends, [1, 3]);
  assert.equal(advanceDirectory(ready, empty), ready);
  assert.deepEqual(
    advanceDirectory(ready, { ...empty, url: url + "?day=1" }).ids,
    [],
  );
});

test("cold directory restores complete official batches without moving the live offset", () => {
  const url = "https://webcatalog.circle.ms/circle/list";
  const ids = Array.from({ length: 203 }, (_, i) => String(i + 1));
  const page = (prev, offset) =>
    advanceDirectory(prev, {
      url,
      visibleIds: ids.slice(offset, offset + 100),
      pageSize: 100,
      atStart: offset === 0,
      more: offset < 200,
    });
  const full = page(page(page({ ids: [] }, 0), 100), 200);
  assert.deepEqual(full.order.ends, [100, 200, 203]);
  const preview = browsePreview([full.order], 0);
  assert.equal(preview.through, 100);
  assert.equal(directoryOffset(preview, "next"), 0);
  const resumed = page({ ...preview, through: 200 }, 0);
  assert.equal(resumed.through, 200);
  assert.equal(directoryOffset(resumed, "next"), 100);
  assert.equal(directoryOffset(resumed, "watch"), 0);
  const second = page(resumed, 100);
  assert.equal(directoryOffset(second, "watch"), 100);
  assert.equal(directoryOffset(second, "next"), 200);
  assert.deepEqual(second.order.ids, ids);
  assert.equal(second.through, 200);
});

test("artwork on an earlier page does not rewind the cursor and a changed page invalidates its stale tail", () => {
  const url = "https://webcatalog.circle.ms/circle/list";
  const ids = ["a", "b", "c", "d", "e"];
  const previous = {
    ids,
    through: 5,
    more: false,
    url,
    order: { url, ids, ends: [2, 4, 5], pageSize: 2 },
  };
  const watchOffset = directoryOffset(previous, "watch", "c");
  assert.equal(watchOffset, 2);
  const update = {
    watchOffset,
    pageSize: 2,
    visibleIds: ["c", "d"],
    url,
    more: true,
    atStart: false,
  };
  assert.equal(advanceDirectory(previous, update), previous);
  const changed = advanceDirectory(previous, {
    ...update,
    visibleIds: ["d", "c"],
  });
  assert.deepEqual(changed.order.ids, ["a", "b", "d", "c"]);
  assert.deepEqual(changed.order.ends, [2, 4]);
});
