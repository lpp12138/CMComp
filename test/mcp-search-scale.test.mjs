import test from "node:test";
import assert from "node:assert/strict";
import { dispatchTool } from "../src/agent.js";

function workspace(booths, preferences = {}, items = []) {
  return { isLocal: true, preferences, t: { event: "C109", booths, items } };
}

test("structured searches count the entire roster but read long card text only on the page", async () => {
  let reads = 0;
  const ctx = workspace(
    Array.from({ length: 12000 }, (_, i) => ({
      id: String(i),
      day: (i % 3) + 1,
      marked: i % 2 === 0,
      rawRow: { 9: "234" },
      get description() {
        reads++;
        return "同人誌";
      },
    })),
  );
  const args = {
    day: 2,
    marked: false,
    genre: "東方Project",
    limit: 7,
    offset: 1995,
  };
  const page = await dispatchTool("search_circles", args, ctx);
  assert.equal(page.total, 2000);
  assert.equal(page.nextOffset, null);
  assert.deepEqual(
    page.results.map((r) => r.id),
    ["11971", "11977", "11983", "11989", "11995"],
  );
  assert.ok(page.results.every((row) => row.genre === "東方Project"));
  assert.ok(
    reads <= page.results.length,
    "off-page descriptions must not be materialized",
  );
});

test("ranked pages preserve original-before-alias order, tie order and full preference counts", async () => {
  const booths = Array.from({ length: 1400 }, (_, i) => ({
    id: String(i),
    name: i % 2 ? "別名" : "青",
    description: i % 3 ? "" : "水彩",
    color: i % 5 ? 1 : 4,
    marked: i % 7 === 0,
  }));
  const ctx = workspace(booths, { include: "水彩", colors: [4] });
  const score = (i) => (i % 3 ? 0 : 16) + (i % 5 ? 0 : 12);
  const ranked = booths
    .map((_, i) => i)
    .filter((i) => i % 7 !== 0)
    .sort((a, b) => (a % 2) - (b % 2) || score(b) - score(a) || a - b);
  const strict = ranked.filter((i) => score(i) > 0);
  for (const matchedOnly of [true, false]) {
    const ids = matchedOnly ? strict : ranked;
    for (const offset of [
      0,
      7,
      28,
      100,
      200,
      400,
      600,
      ids.length - 4,
      ids.length,
      ids.length + 1,
    ]) {
      const page = await dispatchTool(
        "recommend_circles",
        {
          query: "青",
          aliases: ["別名"],
          marked: false,
          matchedOnly,
          offset,
          limit: 17,
        },
        ctx,
      );
      assert.equal(page.total, ids.length);
      assert.equal(page.matchedTotal, strict.length);
      assert.equal(
        page.nextOffset,
        offset + 17 < ids.length ? offset + 17 : null,
      );
      assert.deepEqual(
        page.results.map((r) => r.id),
        ids.slice(offset, offset + 17).map(String),
      );
      for (const row of page.results)
        assert.deepEqual(row.match, { query: row.name, fields: ["name"] });
    }
  }
});

test("a star alone can affect ordinary rank but never counts as strict preference evidence", async () => {
  const ctx = workspace(
    [
      { id: "star", marked: true },
      { id: "color", marked: true, color: 4 },
      { id: "topic", marked: true, description: "水彩" },
      { id: "rest", marked: false },
    ],
    { learn: true, colors: [4], include: "水彩" },
  );
  for (const args of [{}, { marked: true }]) {
    const all = await dispatchTool("recommend_circles", args, ctx);
    assert.deepEqual(all.results.find((row) => row.id === "star").reasons, [
      "已星标",
    ]);
    assert.equal(all.matchedTotal, 2);
    const strict = await dispatchTool(
      "recommend_circles",
      { ...args, matchedOnly: true },
      ctx,
    );
    assert.deepEqual(
      strict.results.map((row) => row.id),
      ["topic", "color"],
    );
    assert.equal(strict.total, strict.matchedTotal);
  }
  ctx.preferences = { learn: true };
  const none = await dispatchTool(
    "recommend_circles",
    { matchedOnly: true, marked: true },
    ctx,
  );
  assert.equal(none.total, 0);
});

test("in-place card, note, genre, preference and order edits invalidate previous matches", async () => {
  const card = {
    id: "same",
    name: "アオイ",
    description: "初版",
    rawRow: { 9: "234", 11: "庭園" },
    circleNote: "購入予定",
    note: "仲間",
    author: "吉田",
  };
  const item = { boothId: card.id, name: "アクスタ" };
  const ctx = workspace([card], { include: "購入予定" }, [item]);
  const find = (query) => dispatchTool("search_circles", { query }, ctx);
  const before = "あおい 初版 庭園 購入予定 仲間 吉田 あくすた 東方";
  assert.equal((await find(before)).total, 1);
  assert.equal(
    (await dispatchTool("recommend_circles", { matchedOnly: true }, ctx)).total,
    1,
  );
  Object.assign(card, {
    name: "ミドリ",
    description: "再版",
    circleNote: "売切",
    note: "代購",
    author: "志村",
  });
  card.rawRow[11] = "紅葉";
  card.rawRow[9] = "111";
  item.name = "ステッカー";
  for (const old of before.split(" "))
    assert.equal((await find(old)).total, 0, old);
  assert.equal(
    (await find("みどり 再版 紅葉 売切 代購 志村 すてっかー 創作")).total,
    1,
  );
  assert.equal(
    (await dispatchTool("recommend_circles", { matchedOnly: true }, ctx)).total,
    0,
  );
  ctx.preferences.include = "再版";
  assert.equal(
    (await dispatchTool("recommend_circles", { matchedOnly: true }, ctx)).total,
    1,
  );
  const other = workspace([{ id: "same", name: "関係なし" }]);
  assert.equal(
    (await dispatchTool("search_circles", { query: "再版" }, other)).total,
    0,
  );
});
