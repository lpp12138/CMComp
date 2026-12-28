import assert from "node:assert/strict";
import test from "node:test";
import { searchCircles } from "../src/discovery.js";

const booths = [
  {
    id: 1,
    name: "あおい",
    author: "作者",
    day: 1,
    hall: "东7",
    space: "A01a",
    color: 2,
    marked: true,
    thumbnailUrl: "cut",
  },
  {
    id: 2,
    name: "Lemon Room",
    author: "作者",
    day: 3,
    hall: "南2",
    space: "a01b",
    color: 2,
    description: "アクリル　スタンド",
    menuUrl: "post",
  },
  {
    id: 3,
    name: "Moon",
    day: 2,
    hall: "东1",
    space: "ア16",
    color: 3,
    note: "既刊",
    imageUrl: "menu",
  },
  {
    id: 4,
    name: "Yuzu",
    day: 3,
    hall: "西1",
    space: "あ16b",
    color: 1,
    circleNote: "予約",
    rawRow: { 11: "ユズ" },
  },
];
const items = [{ boothId: 2, name: "ﾚﾓﾝｾｯﾄ" }];
const ids = (q, p, all = booths) =>
  searchCircles(all, items, typeof q === "string" ? { query: q } : q, p).map(
    (b) => b.id,
  );
test("cross-day search uses names, readings, kana, descriptions and associated items together", () => {
  assert.deepEqual(ids("アオイ"), [1]);
  assert.deepEqual(ids("作者　あくりる れもん"), [2]);
  assert.deepEqual(ids("ユズ 予約"), [4]);
  assert.deepEqual(ids("既刊"), [3]);
  assert.deepEqual(ids({ day: 0, hasMenu: true }), [2, 3]);
  assert.deepEqual(ids({ day: 3, color: 2 }), [2]);
  assert.deepEqual(ids({ marked: true }), [1]);
  assert.deepEqual(ids({ day: 3, limit: 1 }), [2]);
});
test("exact table search preserves Latin and kana block distinctions, hall and side", () => {
  assert.deepEqual(ids("Ａ-１"), [1]);
  assert.deepEqual(ids("a01"), [2]);
  assert.deepEqual(ids("南2 A01"), []);
  assert.deepEqual(ids("東７「Ａ」０１ｂ"), []);
  assert.deepEqual(ids("東７ Ａ０１a 作者"), [1]);
  assert.deepEqual(ids("ア16ab"), [3]);
  assert.deepEqual(ids("あ16"), [4]);
});
test("preferences rank compound terms, hide exclusions only on demand and apply before limit", () => {
  const prefs = {
    include: "予約，あくりる すたんど\nmoon",
    exclude: "ｾｯﾄ",
    colors: [1],
  };
  assert.deepEqual(ids({ preferred: true, limit: 2 }, prefs), [4, 3]);
  assert.deepEqual(ids({}, prefs), [1, 2, 3, 4]);
  assert.deepEqual(
    searchCircles(booths, items, { preferred: true }, prefs)[0].reasons,
    ["予約", "偏好色 1"],
  );
  assert.ok(!("score" in booths[0]));
});
test("learning is neutral with all or no stars, and uses all days as evidence", () => {
  const reversed = [...booths].reverse();
  for (const marked of [true, false]) {
    const all = reversed.map((b) => ({ ...b, marked }));
    assert.deepEqual(
      ids({ preferred: true }, { learn: true }, all),
      [4, 3, 2, 1],
    );
  }
  const results = searchCircles(
    reversed,
    items,
    { preferred: true, day: 3 },
    { learn: true },
  );
  assert.deepEqual(
    results.map((b) => b.id),
    [2, 4],
  );
  assert.deepEqual(results[0].reasons, ["星标作者", "常标颜色 2"]);
});
test("Japanese genres support direct search, phrase preferences and cross-day learning", () => {
  const list = booths.map((b) => ({
    ...b,
    genre: [1, 3].includes(b.id) ? "ゲーム" : "創作",
  }));
  assert.deepEqual(ids("げーむ", {}, list), [1, 3]);
  assert.deepEqual(
    ids({ preferred: true }, { include: "ゲーム" }, list),
    [1, 3, 2, 4],
  );
  const hit = searchCircles(
    list,
    [],
    { preferred: true, day: 2 },
    { learn: true },
  )[0];
  assert.ok(hit.reasons.includes("常标题材 ゲーム"));
});

test("directory combines hall, genre, menu, star, color, date and query without changing input", () => {
  const rows = [
    { ...booths[0], hall: "東７ホール", genre: "Games", menuUrl: "post" },
    { ...booths[0], id: 4, hall: "东7", genre: "Games", imageUrl: "photo" },
    { ...booths[0], id: 5, hall: "东7", genre: "Games" },
    { ...booths[0], id: 6, hall: "西3·4", genre: "Games", menuUrl: "post" },
  ];
  const before = structuredClone(rows);
  const all = {
    hall: "东7",
    day: 1,
    marked: true,
    hasMenu: true,
    color: 2,
    genre: "Games",
    query: "作者",
  };
  assert.deepEqual(
    searchCircles(rows, [], all).map((b) => b.id),
    [1, 4],
  );
  for (const patch of [
    { day: 2 },
    { genre: "Art" },
    { color: 1 },
    { query: "missing" },
  ])
    assert.equal(searchCircles(rows, [], { ...all, ...patch }).length, 0);
  assert.deepEqual(
    searchCircles(rows, [], { hall: "西3·4" }).map((b) => b.id),
    [6],
  );
  assert.deepEqual(rows, before);
});

test("weekday and romanized addresses retain literal block, hall and side distinctions", () => {
  const list = ["イ29a", "イ29b", "I29ab", "い29a", "i29a", "イ29b"].map(
    (space, i) => ({
      id: i + 1,
      day: i === 5 ? 2 : 1,
      name: "Circle",
      space,
      hall: ["东1", "东1", "东7", "西2", "南2", "东1"][i],
    }),
  );
  const find = (q) => ids(q, {}, list).sort();
  assert.deepEqual(find("火 东 i29"), [1, 2, 3]);
  assert.deepEqual(find("火曜日 東１ホール「イ」２９Ｂ"), [2]);
  assert.deepEqual(find("火耀日东i29a"), [1, 3]);
  assert.deepEqual(find("周二 东 i29a"), [1, 3]);
  assert.deepEqual(find("1日目(火)東1イ29a"), [1]);
  assert.deepEqual(find("2日目(火)東1イ29a"), []);
  assert.deepEqual(find("水曜 東イ29"), [6]);
  assert.deepEqual(find("木 東イ29"), []);
  assert.deepEqual(find("西 i 29"), [4]);
  assert.deepEqual(find("南 i 29"), [5]);
  assert.deepEqual(find("东 I29"), [3]);
  assert.deepEqual(find("東イ29"), [1, 2, 6]);
});

test("local AB addresses include separate a and b rows as well as joint circles", () => {
  const rows = ["せ11a", "せ11b", "セ11ab", "セ12a"].map((space, i) => ({
    id: i + 1,
    day: 1,
    name: "Test",
    space,
    hall: i < 2 ? "西2" : "东2",
  }));
  assert.deepEqual(ids("se 11ab", {}, rows).sort(), [1, 2, 3]);
  assert.deepEqual(ids("se 11b", {}, rows).sort(), [2, 3]);
});

test("local notes, day and star filters still apply to saved records", () => {
  const rows = [
    { id: "saved", webId: "1", day: 2, name: "Alpha", note: "watercolor", marked: true },
    { id: "manual", day: 2, name: "Beta", note: "watercolor" },
    { id: "other", day: 1, name: "Gamma", note: "watercolor" },
  ];
  const filter = { query: "watercolor", day: 2 };
  assert.deepEqual(searchCircles(rows, [], filter).map((b) => b.id).sort(), ["manual", "saved"]);
  assert.deepEqual(searchCircles(rows, [], { ...filter, marked: true }).map((b) => b.id), ["saved"]);
});

test("day and venue filters group local halls and infer missing halls from placement", () => {
  const rows = [
    { day: 1, hall: "東1" },
    { day: 1, hall: "东3" },
    { day: 2, hall: "东2" },
    { day: 1, space: "Ｂ01a" },
    { day: 1, space: "ｂ01a" },
  ];
  const list = (area) => searchCircles(rows, [], { day: 1, area });
  assert.deepEqual(list("e123").map((b) => b.hall), ["東1", "东3"]);
  assert.equal(list("e7")[0].space, "Ｂ01a");
  assert.equal(list("s12")[0].space, "ｂ01a");
});
