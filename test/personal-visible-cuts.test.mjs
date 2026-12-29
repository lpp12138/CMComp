import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { personalApi as api } from "../src/personal.js";

const empty = await api("backup");
test.beforeEach(() => api("restore", "POST", empty));

const desk = { webId: "550001", day: 3, name: "Test", space: "ア16ab" };
const other = { webId: "550002", day: 3, name: "Other", space: "ア17a" };
const image = (text) => "data:image/jpeg;base64," + btoa(text);
const read = async (url) => (await fetch(url)).text();
const repair = (...rows) =>
  api("webcatalog", "POST", { rows, visibleCuts: true });

test("visible cut patches use committed images without a second workspace or image read", async (t) => {
  await api("webcatalog", "POST", { rows: [desk, other] });
  const [booth] = (await api("team")).booths;
  await api("booths/" + booth.id, "PATCH", { note: "personal note" });
  const get = t.mock.method(IDBObjectStore.prototype, "get");
  const saved = await repair(
    {
      ...desk,
      revision: "2",
      author: "Author",
      images: [image("A"), image("B")],
    },
    other,
  );
  assert.deepEqual(
    get.mock.calls.map((call) => call.this.name),
    ["workspace"],
  );
  assert.equal(saved.matched, 1);
  assert.equal(saved.enriched, 1);
  assert.equal(saved.cutUpdates.length, 1);
  const [patch] = saved.cutUpdates;
  assert.equal(patch.id, booth.id);
  assert.equal(patch.author, "Author");
  assert.equal(patch.catalogRevision, "2");
  assert.equal(patch.note, "personal note");
  assert.equal(await read(patch.thumbnailUrl), "A");
  assert.equal(await read(patch.secondThumbnailUrl), "B");
  assert.deepEqual(patch, (await api("team")).booths[0]);
  const backup = await api("backup");
  assert.equal(Object.keys(backup.images).length, 2);
  assert.ok(!JSON.stringify(backup).includes("blob:"));
  const { personalApi: reopen } =
    await import("../src/personal.js?visibleCuts");
  const [reloaded] = (await reopen("team")).booths;
  assert.equal(await read(reloaded.thumbnailUrl), "A");
  assert.equal(await read(reloaded.secondThumbnailUrl), "B");
});

test("AB previews fill only the missing half, full cuts replace both and release old URLs", async () => {
  await api("webcatalog", "POST", {
    rows: [{ ...desk, images: [image("large A")] }],
  });
  const [first] = (await api("team")).booths;
  const saved = await repair({
    ...desk,
    mapPreview: true,
    images: [image("small A"), image("small B")],
  });
  const [preview] = saved.cutUpdates;
  assert.equal(preview.thumbnailUrl, first.thumbnailUrl);
  assert.equal(await read(preview.thumbnailUrl), "large A");
  assert.equal(await read(preview.secondThumbnailUrl), "small B");
  const watch = await api("webcatalog", "POST", {
    rows: [{ ...desk, images: [image("updated A"), image("large B")] }],
  });
  assert.equal(watch.cutUpdates, undefined);
  const [booth] = (await api("team")).booths;
  assert.equal(await read(booth.thumbnailUrl), "updated A");
  assert.equal(await read(booth.secondThumbnailUrl), "large B");
  await assert.rejects(fetch(preview.thumbnailUrl));
  await assert.rejects(fetch(preview.secondThumbnailUrl));
  assert.equal(Object.keys((await api("backup")).images).length, 2);
});

test("new booths and cold attachments require a full reload", async () => {
  const added = await repair({ ...desk, images: [image("A")] });
  assert.equal(added.added, 1);
  assert.equal(added.cutUpdates, undefined);
  const cold = await repair({ ...desk, author: "Test" });
  assert.equal(cold.enriched, 1);
  assert.equal(cold.cutUpdates, undefined);
  const [before] = (await api("team")).booths;
  const batch = await repair({ ...desk, images: [image("B")] }, other);
  assert.equal(batch.added, 1);
  assert.equal(batch.cutUpdates, undefined);
  const team = await api("team");
  assert.equal(team.booths.length, 2);
  assert.equal(await read(team.booths[0].thumbnailUrl), "B");
  await assert.rejects(fetch(before.thumbnailUrl));
});

test("an aborted visible repair leaves prior object URLs and storage intact", async (t) => {
  await api("webcatalog", "POST", {
    rows: [{ ...desk, images: [image("A")] }],
  });
  const [before] = (await api("team")).booths;
  const create = t.mock.method(URL, "createObjectURL");
  const put = t.mock.method(IDBObjectStore.prototype, "put", () => {
    throw Error("storage full");
  });
  await assert.rejects(
    repair({ ...desk, images: [image("new")] }),
    /storage full/,
  );
  put.mock.restore();
  assert.equal(create.mock.callCount(), 0);
  assert.equal(await read(before.thumbnailUrl), "A");
  assert.deepEqual((await api("team")).booths[0], before);
});

test("precache counts actual missing cuts after merging a partial AB refresh", async () => {
  const save = (...rows) =>
    api("webcatalog", "POST", { rows, directory: true, precacheCuts: true });
  assert.equal(
    (await save({ ...desk, images: [image("a")] }, other)).incompleteCuts,
    2,
  );
  assert.equal(
    (await save({ ...desk, images: [image("a"), image("b")] }, other))
      .incompleteCuts,
    1,
  );
  assert.equal(
    (await save(desk, { ...other, images: [image("other")] })).incompleteCuts,
    0,
  );
  assert.equal((await save(desk, other)).incompleteCuts, 0);
});

test("full list artwork replaces cached cuts while tile previews cannot downgrade them", async () => {
  await api("webcatalog", "POST", { rows: [desk] });
  await repair({ ...desk, images: [image("A"), image("B")] });
  await repair({ ...desk, images: [image("new A"), image("new B")] });
  await repair({ ...desk, mapPreview: true, images: [image("small A"), image("small B")] });
  const [saved] = (await api("team")).booths;
  assert.equal(await read(saved.thumbnailUrl), "new A");
  assert.equal(await read(saved.secondThumbnailUrl), "new B");
});

test("a late visible list cannot overwrite a committed detail pair, but its neighbor and a later refresh still save", async () => {
  const { fetchMapCuts } = await import("../src/circleSync.js");
  await api("webcatalog", "POST", { rows: [desk, other] });
  const gate = Promise.withResolvers();
  const load = request => fetchMapCuts({
    day: desk.day, spaces: [desk.space, other.space], targets: [desk, other],
    visibleCuts: true, request,
  });
  const page = text => ({ status: "ready", rows: [
    { ...desk, images: [image(text + " A"), image(text + " B")] },
    { ...other, images: [image("neighbor")] },
  ] });
  const pending = load(() => gate.promise);
  await api("cuts", "POST", {
    format: "cmcomp-cuts-C109", upgrade: true, detailCut: true,
    rows: [{ ...desk, images: [image("detail A"), image("detail B")] }],
  });
  const [before] = (await api("team")).booths;
  gate.resolve(page("old"));
  const result = await pending;
  const [after, neighbor] = (await api("team")).booths;
  assert.equal(await read(after.thumbnailUrl), "detail A");
  assert.equal(await read(after.secondThumbnailUrl), "detail B");
  assert.equal(after.thumbnailUrl, before.thumbnailUrl);
  assert.equal(await read(neighbor.thumbnailUrl), "neighbor");
  assert.equal(result.matched, 1);
  await load(async () => page("later"));
  assert.equal(await read((await api("team")).booths[0].thumbnailUrl), "later A");
});

test("first binding a favorite protects it across directory readers without exporting request timing", async () => {
  const { cutClock } = await import("../src/cutClock.js");
  const { webId, ...favorite } = other;
  await api("favorites", "POST", { rows: [{ ...favorite, sourceId: "C109:12199" }] });
  const [before] = (await api("team")).booths;
  const cutReadAt = cutClock();
  await api("webcatalog", "POST", {
    detailCut: true, bindId: before.id, rows: [{ ...other, images: [image("detail")] }],
  });
  const { personalApi: otherTab } = await import("../src/personal.js?otherTab");
  const saved = await otherTab("webcatalog", "POST", {
    directory: true, cutReadAt, rows: [{ ...other, images: [image("late")] }],
  });
  assert.equal(saved.matched, 0);
  const [after] = (await otherTab("team")).booths;
  assert.equal(after.webId, webId);
  assert.equal(await read(after.thumbnailUrl), "detail");
  assert.equal("detailCutAt" in after, false);
  assert.equal("detailCutAt" in (await api("backup")).workspace.booths[0], false);
});
