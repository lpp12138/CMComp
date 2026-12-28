import "./company-fixture.mjs";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { personalApi as api } from "../src/personal.js";

const booth = { id: "circle", day: 1, name: "Circle" };
const book = {
  id: "book",
  boothId: booth.id,
  name: "Book",
  price: 500,
  quantity: 2,
};
function merge(event, scope) {
  return api(
    "sync-purchases",
    "POST",
    {
      scope,
      active: () => true,
      remote: { revision: 1, booths: [booth], items: [book] },
    },
    event,
  );
}
const empty = await api("backup");

test("a local restore forgets all identities' baselines only for the restored event", async () => {
  await merge("C109", "a");
  await merge("C109", "b");
  await merge("C110", "a");
  await api("items/book", "DELETE", undefined, "C110");
  await api("restore", "POST", empty);
  assert.deepEqual((await merge("C110", "a")).upload.items, []);
  assert.equal((await merge("C109", "a")).upload, null);
  assert.equal((await api("team")).items.length, 1);
  await api("items/book", "DELETE");
  assert.equal((await merge("C109", "b")).upload, null);
  assert.equal((await api("team")).items.length, 1);
});

test("a failed local restore preserves pending edits and the corresponding baseline", async () => {
  await api("restore", "POST", empty);
  await merge("C109", "a");
  const invalid = await api("backup");
  invalid.workspace.items[0].price = Number.MAX_SAFE_INTEGER;
  await api("items/book", "DELETE");
  await assert.rejects(api("restore", "POST", invalid), /金额超限/);
  assert.deepEqual((await merge("C109", "a")).upload.items, []);
});
