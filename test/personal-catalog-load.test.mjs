import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { indexCuts } from "../src/mapCuts.js";
import { packCatalog } from "../src/useCatalogWindow.js";
import { localDirectoryRows } from "../src/discovery.js";
import { mapBoothFields } from "../src/boothFields.js";
import { personalApi as api } from "../src/personal.js";

const empty = await api("backup");
test.beforeEach(() => api("restore", "POST", empty));

const row = { name: "Demo", webId: "551111", day: 3, space: "ア16a" };

test("unchanged catalog watches skip workspace writes but persist a revision-only change", async (t) => {
  const watch = (entry) =>
    api("webcatalog", "POST", { rows: [entry], visibleCuts: true });
  await watch(row);
  const put = t.mock.method(IDBObjectStore.prototype, "put");
  await watch(row);
  assert.equal(put.mock.callCount(), 0);
  const saved = await watch({ ...row, revision: "2" });
  assert.equal(put.mock.callCount(), 1);
  assert.equal(saved.cutUpdates[0].catalogRevision, "2");
  assert.equal((await api("team")).booths[0].catalogRevision, "2");
});

test("cold reads batch consecutive cuts, skip foreign blobs and preserve gaps", async (t) => {
  await api("team");
  const count = 1200;
  const booths = Array.from({ length: count }, (_, i) => ({
    ...row,
    id: String(i),
    webId: String(100000 + i),
    cutIds: [String(9999 - i)],
  }));
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open("cmcomp-personal");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(["images", "workspace"], "readwrite");
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      tx.objectStore("workspace").put({ booths, items: [], maps: {} }, "C109");
      const images = tx.objectStore("images");
      for (const booth of booths)
        if (booth.id !== "10")
          images.put(new Blob([booth.id]), booth.cutIds[0]);
      images.put(new Blob(["unrelated"]), "9300-other");
    });
    const get = t.mock.method(IDBObjectStore.prototype, "get");
    const scan = t.mock.method(IDBObjectStore.prototype, "getAll");
    const create = t.mock.method(URL, "createObjectURL");
    const { booths: loaded } = await api("team");
    const decorated = loaded.map((b) => mapBoothFields(b, (fields) => ({
      ...fields, syncing: false,
    })));
    const ranked = localDirectoryRows(decorated, [], { preferred: true }, { include: "Demo" });
    packCatalog(ranked, 5, 2, -1);
    const cuts = indexCuts(decorated);
    assert.equal(cuts.has("web:" + booths[10].webId), false);
    assert.equal(cuts.has("web:" + booths[0].webId), true);
    assert.equal(create.mock.callCount(), 0);
    assert.equal(decorated[0].thumbnailUrl, loaded[0].thumbnailUrl);
    assert.equal(create.mock.callCount(), 1);
    assert.equal(decorated[1].thumbnailUrl, loaded[1].thumbnailUrl);
    assert.equal(create.mock.callCount(), 2);
    assert.deepEqual(
      get.mock.calls.map((call) => call.this.name),
      ["workspace"],
    );
    assert.ok(scan.mock.callCount() > 0 && scan.mock.callCount() <= 4);
    for (const call of scan.mock.calls)
      assert.equal(call.arguments[0].includes("9300-other"), false);
    assert.equal(loaded[10].thumbnailUrl, "");
    for (const i of [0, 9, 11, 698, 699, 700, 1199])
      assert.equal(
        await (await fetch(loaded[i].thumbnailUrl)).text(),
        String(i),
      );

    // A small workspace whose keys are beyond the bounded scan must still load.
    const tx = db.transaction("workspace", "readwrite");
    tx.objectStore("workspace").put(
      { booths: booths.slice(0, 150), items: [], maps: {} },
      "C109",
    );
    const { personalApi: reopen } = await import("../src/personal.js?small");
    const small = await reopen("team");
    assert.equal(
      await (await fetch(small.booths[149].thumbnailUrl)).text(),
      "149",
    );
    assert.equal(small.booths[10].thumbnailUrl, "");
  } finally {
    db.close();
  }
});

test("a changed favorite web ID frees the old ID for another row in the same import", async () => {
  const favorite = { ...row, name: "New", sourceId: "one", webId: "771111" };
  await api("favorites", "POST", { rows: [favorite] });
  const result = await api("favorites", "POST", {
    rows: [
      { ...favorite, webId: "771112" },
      { ...favorite, sourceId: "two", name: "Another", space: "ア19a" },
    ],
  });
  assert.deepEqual(result, { updated: 1, added: 1 });
  const saved = (await api("team")).booths.filter((b) => b.sourceId);
  assert.deepEqual(saved.map((b) => b.webId), ["771112", "771111"]);
});

test("a new official page reuses committed cuts without fetching them again", async (t) => {
  const webId = "883333";
  const saved = await api("webcatalog", "POST", {
    directory: true,
    rows: [{ ...row, name: "Page", webId, images: ["data:image/jpeg;base64,YQ=="] }],
  });
  assert.equal(saved.added, 1);
  const get = t.mock.method(IDBObjectStore.prototype, "get");
  const team = await api("team");
  assert.deepEqual(get.mock.calls.map((call) => call.this.name), ["workspace"]);
  const booth = team.booths.find((b) => b.webId === webId);
  assert.equal(await (await fetch(booth.thumbnailUrl)).text(), "a");
});
