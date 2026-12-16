import test from "node:test";
import assert from "node:assert/strict";
import { settleChatScreen, chatScreenRows } from "../src/feed.js";

const url = "https://webcatalog.circle.ms/circle/list?keyword=flowers";
const empty = { url, status: "empty", rows: [], visibleIds: [] };
const skeleton = {
  url,
  status: "ready",
  visibleIds: ["1", "2"],
  rows: [
    { webId: "1", images: [] },
    { webId: "2", images: [] },
  ],
};
const ready = { ...skeleton, rows: [{ webId: "2", images: ["cut"] }] };
const signal = new AbortController().signal;

test("a delayed screen can fill its cuts on one additional watch", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const queue = [empty, skeleton, ready];
  const result = settleChatScreen(empty, async () => queue.shift(), signal);
  for (const ms of [300, 600, 450]) {
    t.mock.timers.tick(ms);
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.deepEqual((await result).rows, [skeleton.rows[0], ready.rows[0]]);
  assert.equal(queue.length, 0);
});

test("watch stops at a changed URL, ignores unrelated cuts and keeps original rows", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const next of [
    empty,
    { ...ready, url: url + "2" },
    { ...ready, rows: [{ webId: "3", images: ["other"] }] },
  ]) {
    const result = settleChatScreen(skeleton, async () => next, signal);
    t.mock.timers.tick(450);
    assert.deepEqual(await result, skeleton);
  }
  const switched = settleChatScreen(
    empty,
    async () => ({ ...ready, url: url + "2" }),
    signal,
  );
  t.mock.timers.tick(300);
  assert.equal(await switched, empty);
});

test("painted cards need no watch, empty results stop after a bounded wait", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const frame of [ready, { ...empty, status: "login" }]) {
    assert.equal(await settleChatScreen(frame, assert.fail, signal), frame);
  }
  let calls = 0;
  const result = settleChatScreen(
    { ...ready, rows: [] },
    async () => {
      calls++;
      return empty;
    },
    signal,
  );
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(1100);
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(await result, empty);
  assert.equal(calls, 4);
});

test("cancellation, authentication and throttling stop polling", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const ctrl = new AbortController();
  const abort = settleChatScreen(empty, assert.fail, ctrl.signal);
  ctrl.abort();
  await assert.rejects(abort, { name: "AbortError" });
  const login = { ...empty, url: "", status: "login" };
  const redirect = settleChatScreen(empty, async () => login, signal);
  t.mock.timers.tick(300);
  assert.equal(await redirect, login);
  const limited = settleChatScreen(
    empty,
    async () => {
      throw Error("429");
    },
    signal,
  );
  t.mock.timers.tick(300);
  await assert.rejects(limited, /429/);
});

test("chat only returns visible fresh records, using personal data for actions and flags", () => {
  const saved = {
    webId: "1",
    id: "personal",
    name: "Old",
    day: 2,
    hall: "西1",
    space: "X01",
    author: "Stale",
    marked: true,
    menuUrl: "private",
  };
  const booths = [
    saved,
    { ...saved, webId: "2", id: "stale" },
    { ...saved, webId: "3", id: "offscreen" },
  ];
  const fresh = { webId: "1", name: "Live", day: 1, space: "ム-３９Ａ" };
  const screen = {
    visibleIds: ["1", "2", "1", "4"],
    rows: [fresh, { ...fresh, webId: "3" }, { ...fresh, webId: "4" }],
  };
  assert.deepEqual(chatScreenRows(screen, booths, 1), [
    {
      id: "personal",
      webId: "1",
      name: "Live",
      day: 1,
      hall: "东3",
      space: "ム39a",
      author: undefined,
      marked: true,
      hasMenu: true,
    },
  ]);
  assert.deepEqual(chatScreenRows(screen, booths, 2), []);
  assert.deepEqual(chatScreenRows({ ...screen, rows: [] }, booths), []);
  assert.deepEqual(chatScreenRows({ ...screen, visibleIds: [] }, booths), []);
  assert.deepEqual(
    chatScreenRows({ ...screen, rows: [{ ...fresh, space: "" }] }, booths),
    [],
  );
  assert.equal(
    chatScreenRows({ rows: [{ ...fresh, author: "New" }] }, booths)[0].author,
    "New",
  );
});
