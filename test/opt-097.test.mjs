import "./company-fixture.mjs";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { personalApi as api } from "../src/personal.js";

test("restore isolates colliding map, photo and cut IDs across events", async () => {
  const next = (path, method, data) => api(path, method, data, "C110");
  const { imageUrl } = await api("map?day=1", "POST",
    new Blob(["original"], { type: "image/png" }), "C109");
  const original = await api("backup", "GET", undefined, "C109");
  const id = original.workspace.maps[1];
  const empty = await next("backup");
  await next("booths", "POST", { name: "Sample", day: 1 });
  const incoming = await next("backup");
  incoming.workspace.maps[1] = id;
  Object.assign(incoming.workspace.booths[0], {
    photoId: id,
    cutIds: ["another", id],
  });
  incoming.images[id] = { type: "image/png", base64: btoa("replacement") };
  incoming.images.another = { type: "image/png", base64: btoa("cut") };
  await next("restore", "POST", incoming);
  const restored = await next("backup");
  const fresh = restored.workspace.maps[1];
  assert.notEqual(fresh, id);
  assert.equal(restored.workspace.booths[0].photoId, fresh);
  const [cut, shared] = restored.workspace.booths[0].cutIds;
  assert.equal(shared, fresh);
  assert.notEqual(cut, fresh);
  assert.deepEqual(restored.images, {
    [fresh]: incoming.images[id],
    [cut]: incoming.images.another,
  });
  assert.equal(incoming.workspace.maps[1], id);
  const view = await next("team");
  assert.equal(await (await fetch(view.maps[1])).text(), "replacement");
  assert.equal(await (await fetch(view.booths[0].thumbnailUrl)).text(), "cut");
  for (const backup of [incoming, empty]) {
    await next("restore", "POST", backup);
    assert.deepEqual(await api("backup", "GET", undefined, "C109"), original);
    assert.equal(await (await fetch(imageUrl)).text(), "original");
  }
});

test("replacing a legacy workspace does not delete another event's shared image", async () => {
  const { imageUrl } = await api("map?day=1", "POST",
    new Blob(["legacy"], { type: "image/png" }), "C109");
  const original = await api("backup", "GET", undefined, "C109");
  const empty = await api("backup", "GET", undefined, "C110");
  await new Promise((resolve, reject) => {
    const request = indexedDB.open("cmcomp-personal");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("workspace", "readwrite");
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      tx.objectStore("workspace").put({
        ...empty.workspace,
        maps: original.workspace.maps,
      }, "C110");
      db.close();
    };
  });
  await api("restore", "POST", empty, "C110");
  assert.deepEqual(await api("backup", "GET", undefined, "C109"), original);
  assert.equal(await (await fetch(imageUrl)).text(), "legacy");
});
