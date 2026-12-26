import "./company-fixture.mjs";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { personalApi as api } from "../src/personal.js";

test("backup rejects missing uploads even when their object URL is cached", async () => {
  const photo = new Blob(["sample"], { type: "image/png" });
  await api("map?day=1", "POST", photo);
  const saved = await api("backup");
  const id = saved.workspace.maps[1];
  assert.ok(saved.images[id]);

  const update = (blob) =>
    new Promise((resolve, reject) => {
      const request = indexedDB.open("cmcomp-personal");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("images", "readwrite");
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
        const images = tx.objectStore("images");
        if (blob) images.put(blob, id);
        else images.delete(id);
        db.close();
      };
    });

  await update(new Blob([], { type: "image/gif" }));
  await assert.rejects(api("backup"), /请上传/);
  await update(null);
  await assert.rejects(api("backup"), /备份缺少图片/);
  await api("restore", "POST", saved);
  assert.deepEqual((await api("backup")).images, saved.images);
});
