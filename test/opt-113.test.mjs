import "./company-fixture.mjs";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { personalApi as api } from "../src/personal.js";

test("personal restore migrates old purchases and drops team identities", async () => {
  const { id: boothId } = await api("booths", "POST", { name: "书摊" });
  const item = await api("items", "POST", { boothId, name: "书", quantity: 2 });
  const saved = await api("backup");
  Object.assign(saved.workspace.items[0], {
    status: "bought",
    buyerId: "buyer",
    requesterId: "other",
  });
  await api("restore", "POST", saved);
  const restored = (await api("backup")).workspace.items;
  assert.deepEqual(restored, [{ ...item, requesterId: "self", purchased: 2 }]);
  assert.equal(saved.workspace.items[0].requesterId, "other");

  await api("items/" + item.id, "PATCH", {
    status: "soldout",
    buyerId: "new-buyer",
    requesterId: "new-requester",
    purchased: 1,
  });
  assert.deepEqual((await api("team")).items, [
    { ...item, requesterId: "self", purchased: 1 },
  ]);
});

test("personal lists imported by earlier versions normalize on next read", async () => {
  const { workspace } = await api("backup");
  workspace.booths = [{ id: "legacy", name: "旧摊位", day: 1 }];
  workspace.items = [
    {
      id: "old",
      boothId: "legacy",
      name: "旧刊",
      price: 100,
      quantity: 3,
      purchased: 1,
      requesterId: "old-user",
      buyerId: "old-buyer",
      status: "bought",
    },
  ];
  await new Promise((resolve, reject) => {
    const req = indexedDB.open("cmcomp-personal");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("workspace", "readwrite");
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      tx.objectStore("workspace").put(workspace, workspace.event);
      db.close();
    };
  });
  const [item] = (await api("backup")).workspace.items;
  assert.equal(item.purchased, 1);
  assert.ok(!("status" in item || "buyerId" in item));
  assert.equal(item.requesterId, "self");
});
