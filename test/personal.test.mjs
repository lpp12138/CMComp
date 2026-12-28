import "./company-fixture.mjs";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { personalApi as api } from "../src/personal.js";

const sample = {
  name: "空の庭",
  day: 3,
  hall: "东1",
  space: "ア-16ab",
  sourceId: "130428",
  color: 1,
  note: "新刊",
  marked: true,
};
const empty = await api("backup");
test.beforeEach(() => api("restore", "POST", empty));

test("personal favorites preserve purchases, manual edits and uploads on repeated imports", async () => {
  const emptyState = await api("team");
  assert.equal(emptyState.personal, true);
  assert.deepEqual(emptyState.booths, []);
  const { id } = await api("booths", "POST", {
    name: sample.name,
    day: 3,
    hall: "东1",
    space: "ア１６ab",
    note: "手记",
  });
  const other = { ...sample, name: "B", sourceId: "102", space: "イ-01b" };
  assert.deepEqual(await api("favorites", "POST", { rows: [sample, other] }), {
    added: 1,
    updated: 1,
  });
  const item = await api("items", "POST", {
    name: "书",
    boothId: id,
    quantity: 2,
    price: 500,
  });
  await api("booths/" + id, "PATCH", { progress: "bought" });
  const { imageUrl } = await api(
    "booths/" + id + "/image",
    "POST",
    new Blob(["hello"], { type: "image/png" }),
  );
  const rows = [
    { ...sample, color: 4, note: "更正", space: "ア-18ab" },
    { ...other, note: "刷新" },
  ];
  assert.deepEqual(await api("favorites", "POST", { rows }), {
    added: 0,
    updated: 2,
  });
  const { booths, items } = await api("team");
  assert.equal(booths[0].note, "手记");
  assert.equal(booths[0].circleNote, "更正");
  assert.equal(booths[0].imageUrl, imageUrl);
  assert.equal(booths[1].note, "刷新");
  assert.equal(booths[0].color, 4);
  assert.equal(booths[0].progressBy, "我");
  assert.equal(booths[0].progress, "bought");
  assert.equal(items[0].id, item.id);
  await api("booths/" + id, "DELETE");
  assert.deepEqual((await api("team")).items, []);
  assert.deepEqual((await api("backup")).images, {});
  await assert.rejects(fetch(imageUrl));
});

test("personal backups carry image bytes, failed updates preserve the old map", async () => {
  const photo = new Blob(["sample"], { type: "image/png" });
  const { imageUrl } = await api("map?day=1", "POST", photo);
  await assert.rejects(api("map?day=1", "POST", new Blob()));
  assert.equal((await api("team")).maps[1], imageUrl);
  const saved = JSON.parse(JSON.stringify(await api("backup")));
  await api("map?day=1", "DELETE");
  await assert.rejects(fetch(imageUrl));
  assert.deepEqual((await api("team")).maps, {});
  await api("restore", "POST", saved);
  const newUrl = (await api("team")).maps[1];
  assert.notEqual(newUrl, imageUrl);
  assert.equal(await (await fetch(newUrl)).text(), "sample");
  await assert.rejects(api("restore", "POST", { ...saved, images: {} }));
  assert.equal((await api("team")).maps[1], newUrl);
});

test("simultaneous writes do not lose records and invalid imports roll back", async () => {
  await Promise.all(
    Array.from({ length: 5 }, (_, i) =>
      api("booths", "POST", { name: String(i) }),
    ),
  );
  await assert.rejects(
    api("favorites", "POST", { rows: [sample, { ...sample, name: "" }] }),
  );
  assert.equal((await api("team")).booths.length, 5);
});

test("invalid CSV links do not prevent valid entries or overwrite local edits", async () => {
  const row = { ...sample, socialUrl: "example.jp" };
  await api("favorites", "POST", { rows: [row] });
  const [booth] = (await api("team")).booths;
  assert.equal(booth.socialUrl, "");
  await api("booths/" + booth.id, "PATCH", {
    name: "本地别名",
    space: "ア17b",
  });
  await api("favorites", "POST", { rows: [sample] });
  const [updated] = (await api("team")).booths;
  assert.equal(updated.name, "本地别名");
  assert.equal(updated.space, "ア17b");
});

test("C109 single and double cuts remain distinct from menu photos and survive backup", async () => {
  await api("favorites", "POST", {
    rows: [
      { ...sample, name: "Ｗｅｂ　Ｃｕｔ", space: "ア16" },
      { ...sample, name: "Other", space: "ア16b", sourceId: "2" },
      { ...sample, name: "Web Cut", space: "ア16", sourceId: "3", day: 1 },
    ],
  });
  const { id } = (await api("team")).booths[0];
  const { imageUrl } = await api(
    "booths/" + id + "/image",
    "POST",
    new Blob(["menu"], { type: "image/png" }),
  );
  const format = "cmcomp-cuts-C109";
  const row = {
    day: 3,
    name: "Web Cut",
    space: "東２「ア」１６ａｂ",
    images: ["left", "right"].map((s) => "data:image/webp;base64," + btoa(s)),
  };
  const text = async (url) => (await fetch(url)).text();
  assert.deepEqual(
    await api("cuts", "POST", {
      format,
      rows: [row, { ...row, space: "ア17" }, { ...row, images: [] }],
    }),
    { matched: 1, skipped: 2 },
  );
  const [pair, neighbor, otherDay] = (await api("team")).booths;
  assert.equal(pair.imageUrl, imageUrl);
  assert.equal(await text(pair.thumbnailUrl), "left");
  assert.equal(await text(pair.secondThumbnailUrl), "right");
  assert.equal(neighbor.thumbnailUrl, undefined);
  assert.equal(otherDay.thumbnailUrl, undefined);
  const saved = JSON.parse(JSON.stringify(await api("backup")));
  assert.equal(Object.keys(saved.images).length, 3);
  await assert.rejects(
    api("cuts", "POST", { format, rows: [{ ...row, images: ["wrong"] }] }),
  );
  assert.equal(await text(pair.thumbnailUrl), "left");
  await api("cuts", "POST", {
    format,
    rows: [{ ...row, images: row.images.slice(1) }],
  });
  await assert.rejects(fetch(pair.thumbnailUrl));
  await assert.rejects(fetch(pair.secondThumbnailUrl));
  const [single] = (await api("team")).booths;
  assert.equal(await text(single.thumbnailUrl), "right");
  assert.equal(single.secondThumbnailUrl, undefined);
  assert.equal(single.imageUrl, imageUrl);
  assert.equal(Object.keys((await api("backup")).images).length, 2);
  await api("restore", "POST", saved);
  const [restored] = (await api("team")).booths;
  assert.equal(await text(restored.thumbnailUrl), "left");
  assert.equal(await text(restored.secondThumbnailUrl), "right");
  assert.equal(await text(restored.imageUrl), "menu");
  await api("booths/" + id, "DELETE");
  await assert.rejects(fetch(restored.thumbnailUrl));
  await assert.rejects(fetch(restored.secondThumbnailUrl));
  assert.deepEqual((await api("backup")).images, {});
});

test("Circle color and memo merge independently without sharing private shopping notes", async () => {
  const importRow = (note, color) =>
    api("favorites", "POST", {
      rows: [
        {
          ...sample,
          note,
          color,
          rawRow: ["Circle", sample.sourceId, String(color)],
        },
      ],
    });
  const read = async () => (await api("team")).booths[0];
  await importRow("original", 3);
  const { id } = await read();
  const change = (data) => api("circle/" + id, "PATCH", data);
  await change({ circleNote: "local\nnew", color: 3 });
  assert.equal((await read()).note, "local\nnew");
  await importRow("original", 18);
  let b = await read();
  assert.equal(b.color, 18);
  assert.equal(b.circleNote, "local\nnew");
  assert.equal(b.circleDirty, true);
  assert.equal(b.rawRow[2], "18");
  await api("booths/" + id, "PATCH", { note: "private shopping" });
  await change({ color: 5 });
  await importRow("local\r\nnew", 18);
  assert.equal((await read()).circleDirty, true);
  await importRow("from Circle", 18);
  b = await read();
  assert.equal(b.circleNote, "from Circle");
  assert.equal(b.color, 5);
  assert.equal(b.note, "private shopping");
  await importRow("updated", 5);
  assert.equal((await read()).circleDirty, false);
  await change({ circleNote: "", color: 9 });
  assert.equal((await read()).circleDirty, true);
  assert.equal((await read()).circleNote, "");
  await change({ circleNote: "updated", color: 5 });
  assert.equal((await read()).circleDirty, false);
  assert.equal((await read()).note, "private shopping");
  await assert.rejects(change({ color: 19 }));
});

test("batch items all share the booth and an invalid last row rolls back", async () => {
  const { id: boothId } = await api("booths", "POST", sample);
  const rows = [{ name: "book", price: 1000, quantity: 2 }, { name: "badge" }];
  await assert.rejects(
    api("items/batch", "POST", {
      boothId,
      rows: [...rows, { name: "invalid", quantity: 0 }],
    }),
  );
  assert.equal((await api("team")).items.length, 0);
  await api("items/batch", "POST", { boothId, rows });
  const { items } = await api("team");
  assert.deepEqual(
    items.map((i) => [i.boothId, i.name, i.price, i.quantity]),
    [
      [boothId, "book", 1000, 2],
      [boothId, "badge", 0, 1],
    ],
  );
});

test("catalog import preserves local work when the same circle becomes an official favorite", async () => {
  const row = {
    name: sample.name,
    day: 3,
    hall: "东1",
    space: "ア16",
    author: "作者",
  };
  assert.deepEqual(await api("catalog", "POST", { rows: [row, row] }), {
    added: 1,
    enriched: 0,
  });
  const [b] = (await api("team")).booths;
  assert.equal(b.marked, false);
  await api("booths/" + b.id, "PATCH", { note: "手记" });
  await api("items", "POST", {
    name: "书",
    boothId: b.id,
    quantity: 1,
    price: 500,
  });
  assert.deepEqual(await api("favorites", "POST", { rows: [sample] }), {
    added: 0,
    updated: 1,
  });
  assert.deepEqual(
    await api("catalog", "POST", { rows: [{ ...row, genre: "插画" }] }),
    { added: 0, enriched: 1 },
  );
  const { booths, items } = await api("team");
  assert.equal(booths.length, 1);
  assert.equal(booths[0].author, "作者");
  assert.equal(booths[0].marked, true);
  assert.equal(booths[0].note, "手记");
  assert.equal(booths[0].id, items[0].boothId);
});

test("web catalog enriches CSV side, keeps pairs and local edits across refreshes", async () => {
  const favorite = { ...sample, space: "ア16" };
  await api("favorites", "POST", { rows: [favorite] });
  const original = (await api("team")).booths[0];
  await api("circle/" + original.id, "PATCH", { circleNote: "保留", color: 5 });
  const img = "data:image/jpeg;base64,YWJj";
  const web = {
    webId: "99",
    day: 3,
    name: sample.name,
    space: "ア16ab",
    images: [img, img],
  };
  const fresh = {
    ...web,
    webId: "100",
    space: "ア17b",
    name: "新摊位",
    images: [],
  };
  const result = await api("webcatalog", "POST", {
    rows: [web, fresh, { ...fresh, space: "??" }],
  });
  assert.deepEqual(result, { added: 1, enriched: 1, matched: 1, skipped: 1 });
  await api("webcatalog", "POST", { rows: [{ ...web, images: [img] }, fresh] });
  await api("favorites", "POST", { rows: [favorite] });
  const { booths } = await api("team");
  assert.equal(booths.length, 2);
  assert.equal(booths[0].space, "ア16ab");
  assert.equal(booths[0].webId, "99");
  assert.equal(booths[0].circleNote, "保留");
  assert.ok(booths[0].secondThumbnailUrl);
  assert.equal(booths[1].hall, "东1");
  assert.equal(booths[1].marked, false);
  const saved = await api("backup");
  assert.equal(Object.keys(saved.images).length, 2);
  assert.equal(saved.workspace.booths[0].images, undefined);
});

test("web color import and confirmed edits preserve separate purchasing notes", async () => {
  const row = {
    webId: "123",
    name: sample.name,
    day: 3,
    space: "ア16ab",
    favoriteColor: 9,
  };
  const refresh = () => api("webcatalog", "POST", { rows: [row] });
  await refresh();
  const [b] = (await api("team")).booths;
  assert.equal(b.marked, true);
  assert.equal(b.color, 9);
  await api("booths/" + b.id, "PATCH", { note: "采购笔记" });
  await api("confirmed/" + b.id, "PATCH", {
    webId: "123",
    marked: true,
    circleNote: "官网",
    color: 18,
  });
  await refresh();
  const [fresh] = (await api("team")).booths;
  assert.equal(fresh.note, "采购笔记");
  assert.equal(fresh.circleNote, "官网");
  assert.equal(fresh.color, 18);
  assert.equal(fresh.circleDirty, false);
  row.favoriteColor = 18;
  row.circleNote = "旧备注";
  await refresh();
  assert.equal((await api("team")).booths[0].circleNote, "官网");
  row.circleNote = "官网";
  await refresh();
  row.favoriteColor = 0;
  await refresh();
  assert.equal((await api("team")).booths[0].marked, false);
});

test("corporate booths are persisted once on first purchase, separately per day", async () => {
  const { missingCompanies } = await import("../src/companies.js");
  const first = missingCompanies([], 1).find((b) => b.space === "1111");
  assert.equal(first.name, "Example 1111");
  assert.equal((await api("team")).booths.length, 0);
  await api("items/batch", "POST", {
    boothId: first.id,
    rows: [{ name: "新刊" }, { name: "挂件" }],
  });
  await api("booths/" + first.id, "PATCH", { marked: true, note: "先排队" });
  const team = await api("team");
  assert.equal(team.items.length, 2);
  assert.equal(team.booths.length, 1);
  assert.equal(team.booths[0].marked, true);
  assert.equal(missingCompanies(team.booths, 1).length, 2);
  assert.equal(missingCompanies(team.booths, 2).length, 3);
  assert.equal(
    missingCompanies([], 1).find((b) => b.space === "1111").marked,
    false,
  );
});

test("progress updates cover the whole booth without overwriting ordinary notes", async () => {
  const { id } = await api("booths", "POST", sample);
  await api("items/batch", "POST", {
    boothId: id,
    rows: [{ name: "book" }, { name: "badge" }],
  });
  for (const progress of ["queued", "other", "bought", "pending"]) {
    const b = await api("booths/" + id, "PATCH", {
      progress,
      progressNote: "13点补货",
    });
    assert.equal(b.progress, progress);
    assert.equal(b.progressNote, progress === "other" ? "13点补货" : "");
    assert.equal(b.note, sample.note);
    assert.equal(b.progressBy, "我");
    assert.ok(Date.parse(b.progressAt));
    const edited = await api("booths/" + id, "PATCH", { marked: true });
    assert.equal(edited.progressAt, b.progressAt);
  }
  assert.ok(
    (await api("team")).items.every(
      (i) => !("status" in i) && !("buyerId" in i),
    ),
  );
});

test("queued Circle edits survive imports and discard superseded acknowledgements", async () => {
  const row = { ...sample, official: true, webId: "655" };
  const refresh = () =>
    api("favorites", "POST", { rows: [row], complete: true });
  await refresh();
  const read = async () => (await api("team")).booths[0];
  const { id } = await read();
  await api("booths/" + id, "PATCH", { note: "个人采购" });
  const queue = (patch) =>
    api("favoritePending/" + id, "PATCH", { marked: true, ...patch });
  const confirm = (revision, patch) =>
    api("confirmed/" + id, "PATCH", { webId: row.webId, revision, ...patch });
  const first = (await queue({ circleNote: "a\r\nb" })).favoritePending;
  assert.deepEqual(first.patch, { marked: true, circleNote: "a\nb" });
  const second = (await queue({ color: 8 })).favoritePending;
  assert.notEqual(first.revision, second.revision);
  assert.deepEqual(second.patch, {
    marked: true,
    circleNote: "a\nb",
    color: 8,
  });
  const latest = (await queue({ circleNote: sample.note, color: sample.color }))
    .favoritePending;
  assert.deepEqual(latest.patch, {
    marked: true,
    circleNote: sample.note,
    color: sample.color,
  });
  await refresh();
  await api("favorites", "POST", { rows: [], complete: true });
  await api("webcatalog", "POST", {
    rows: [
      {
        ...row,
        space: "ア16ab",
        favoriteColor: 6,
        circleNote: "old",
        images: [],
      },
    ],
  });
  await confirm(second.revision, second.patch);
  await confirm(undefined, second.patch);
  const pending = await read();
  assert.deepEqual(pending.favoritePending, latest);
  assert.equal(pending.circleDirty, true);
  assert.equal(pending.marked, true);
  assert.equal(pending.circleNote, sample.note);
  assert.equal(pending.color, sample.color);
  assert.equal(pending.note, "个人采购");
  const done = await confirm(latest.revision, latest.patch);
  assert.equal(done.favoritePending, undefined);
  assert.equal(done.circleDirty, false);
  assert.equal(done.circleBase, undefined);
  await confirm(second.revision, second.patch);
  assert.equal((await read()).color, sample.color);
  assert.equal((await read()).note, "个人采购");
});

test("re-adding a Circle star before removal is confirmed restores unsent fields across imports", async () => {
  const row = {
    day: 1,
    space: "ア16ab",
    name: "Flower",
    webId: "234",
    favoriteColor: 0,
    images: [],
  };
  await api("webcatalog", "POST", { rows: [row] });
  const read = async () => (await api("team")).booths[0];
  const { id } = await read();
  const queue = (patch) => api("favoritePending/" + id, "PATCH", patch);
  const added = await queue({ marked: true, circleNote: "edit", color: 3 });
  assert.equal(added.marked, true);
  assert.equal(added.note, "edit");
  const removed = await queue({ marked: false });
  assert.deepEqual(removed.favoritePending.patch, { marked: false });
  await api("favorites", "POST", {
    rows: [{ ...row, sourceId: "234", official: true, color: 5, note: "old" }],
  });
  assert.equal((await read()).marked, false);
  assert.equal((await read()).color, 0);
  assert.equal((await read()).circleNote, "");
  const again = await queue({ marked: true });
  assert.deepEqual(again.favoritePending.patch, {
    marked: true,
    color: 3,
    circleNote: "edit",
  });
  await api("confirmed/" + id, "PATCH", {
    revision: removed.favoritePending.revision,
    webId: row.webId,
    marked: false,
    color: 0,
  });
  assert.equal((await read()).marked, true);
  await assert.rejects(queue({ marked: true, color: 20 }));
  assert.deepEqual((await read()).favoritePending, again.favoritePending);
});

test("invalid item or day cannot replace a working workspace, progress advances within one tick", async (t) => {
  const b = await api("booths", "POST", sample);
  await api("items", "POST", { boothId: b.id, name: "Book", quantity: 1 });
  const saved = await api("backup");
  saved.workspace.items[0].purchased = 2;
  await assert.rejects(api("restore", "POST", saved), /已购/);
  assert.equal((await api("team")).items.length, 1);
  saved.workspace.event = "C110";
  saved.workspace.items = [];
  await assert.rejects(api("restore", "POST", saved, "C110"), /日期/);
  t.mock.method(Date, "now", () => 1700000000000);
  const first = await api("booths/" + b.id, "PATCH", { progress: "queued" });
  const second = await api("booths/" + b.id, "PATCH", { progress: "bought" });
  assert.ok(second.progressAt > first.progressAt);
});

test("catalog matches exact sides regardless of insertion order and isolates ab", async () => {
  const name = "Side test";
  const row = { name, day: 1, hall: "东1" };
  for (const space of ["ケ５４Ａ", "ケ54b"])
    await api("booths", "POST", { ...row, space });
  const rows = ["a", "ab", "b"].map((side, i) => ({
    ...row, space: "ケ54" + side, webId: String(500 + i),
  }));
  await api("webcatalog", "POST", { rows });
  const { booths } = await api("team");
  assert.deepEqual(booths.map((v) => [v.space, v.webId]), [
    ["ケ54a", "500"],
    ["ケ54b", "502"],
    ["ケ54ab", "501"],
  ]);
});

test("CSV favorite with omitted a/ab suffix cannot claim the b catalog entry", async () => {
  const row = { name: "Side test", day: 1, hall: "东1" };
  await api("webcatalog", "POST", {
    rows: [{ ...row, space: "ケ54b", webId: "600" }],
  });
  await api("favorites", "POST", {
    rows: [{ ...row, space: "ケ54", rawRow: ["Circle"], sourceId: "C109:200" }],
  });
  const { booths } = await api("team");
  assert.equal(booths.length, 2);
  assert.equal(booths[0].webId, "600");
  assert.equal(booths[0].marked, false);
  assert.equal(booths[1].sourceId, "C109:200");
  assert.equal(booths[1].webId, undefined);
});
