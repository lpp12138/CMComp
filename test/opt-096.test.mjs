import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { personalApi as api } from "../src/personal.js";

const row = {
  name: "Offline edits",
  day: 1,
  space: "ア16a",
  sourceId: "960",
  webId: "961",
  color: 6,
  note: "server",
};
const empty = await api("backup");
test.beforeEach(async () => {
  await api("restore", "POST", empty);
  await api("favorites", "POST", { rows: [row] });
});

const read = async () => (await api("team")).booths[0];
const queue = async (patch) =>
  api("favoritePending/" + (await read()).id, "PATCH", patch);

test("re-starring before confirmation recovers offline edits through repeated removal and stale acknowledgements", async () => {
  const { id } = await read();
  await api("booths/" + id, "PATCH", { note: "private" });
  await queue({ color: 8 });
  await queue({ circleNote: "draft\r\nline" });
  const removed = await queue({ marked: false });
  assert.deepEqual(removed.favoritePending.patch, { marked: false });
  assert.equal(removed.color, 0);
  assert.equal(removed.circleNote, "");
  await queue({ marked: false });
  await queue({ marked: true });
  await api("confirmed/" + id, "PATCH", {
    revision: removed.favoritePending.revision,
    marked: false,
    webId: row.webId,
  });
  const restored = await read();
  assert.deepEqual(restored.favoritePending.patch, {
    marked: true,
    color: 8,
    circleNote: "draft\nline",
  });
  assert.equal(restored.note, "private");
  assert.equal(restored.color, 8);
  assert.equal(restored.circleNote, "draft\nline");
});

test("explicit re-add fields win, then confirmed removal expires the pending draft", async () => {
  await queue({ color: 9, circleNote: "pending" });
  await queue({ marked: false });
  const again = await queue({ marked: true, circleNote: "" });
  assert.deepEqual(again.favoritePending.patch, {
    marked: true,
    circleNote: "",
    color: 9,
  });
  const removed = await queue({ marked: false });
  await api("confirmed/" + removed.id, "PATCH", {
    revision: removed.favoritePending.revision,
    marked: false,
    webId: row.webId,
  });
  const fresh = await queue({ marked: true });
  assert.deepEqual(fresh.favoritePending.patch, { marked: true });
});

test("re-starring a clean favorite does not replay previously synced fields", async () => {
  await queue({ marked: false });
  const again = await queue({ marked: true });
  assert.deepEqual(again.favoritePending.patch, { marked: true });
});

test("a legacy offline Circle edit recovers only the changed field", async () => {
  const { id } = await read();
  await api("circle/" + id, "PATCH", { circleNote: "unsent" });
  await queue({ marked: false });
  const again = await queue({ marked: true });
  assert.deepEqual(again.favoritePending.patch, {
    marked: true,
    circleNote: "unsent",
  });
});
