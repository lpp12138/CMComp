import "fake-indexeddb/auto";
import { personalApi as api } from "../src/personal.js";
import test from "node:test";
import assert from "node:assert/strict";
test("duplicate booth IDs cannot replace the active workspace", async () => {
  const original = await api("booths", "POST", {
    name: "original",
    day: 1,
    space: "A01",
    hall: "东1",
  });
  const saved = await api("backup");
  saved.workspace.booths = [
    { ...original, name: "one" },
    { ...original, name: "two", space: "A02" },
  ];
  await assert.rejects(api("restore", "POST", saved), /重复/);
  const item = {
    id: "book",
    boothId: original.id,
    name: "book",
    price: 500,
    quantity: 1,
  };
  saved.workspace.booths = [original];
  for (const items of [
    [item, item],
    [{ ...item, id: "" }],
    [{ ...item, boothId: "missing" }],
  ]) {
    saved.workspace.items = items;
    await assert.rejects(api("restore", "POST", saved));
  }
  const before = (await api("team")).booths;
  assert.deepEqual(
    before.map((b) => b.name),
    ["original"],
  );
});
