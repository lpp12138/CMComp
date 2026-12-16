import "./company-fixture.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  plans,
  corporatePlans,
  available,
  hasTableFootprint,
  resolveSpace,
  groupForHall,
  locate,
} from "../src/layout.js";
import { desks, visibleTables } from "../src/venueData.js";
import { readFavorites, shareFields, writeFavorites } from "../src/circle.js";

// Query the same projected spatial index the venue uses for pointer hits.
function hitAt(code, day, offset = 0) {
  const { x, y, w, floor } = desks.get(code);
  return visibleTables(floor, { x: x + w * offset, y, w: 0, h: 0 }, day).find(
    (point) => point.code === code,
  );
}

test("C109 every table has a distinct code, its center inside the correct plan and an exact lookup", () => {
  const all = Object.values(plans).flatMap((p) => p.tables);
  assert.equal(all.length, 5607);
  assert.equal(new Set(all.map((t) => t.code)).size, 5607);
  for (const t of all) {
    const [x, y, w, h] = plans[t.group].bounds;
    assert.ok(t.x >= x && t.x <= x + w && t.y >= y && t.y <= y + h);
    if (available(t, 1)) assert.equal(resolveSpace(t.code, 1, t.hall)?.x, t.x);
  }
  assert.deepEqual(
    [1, 2, 3].map((day) => all.filter((t) => available(t, day)).length),
    [5549, 5497, 5461],
  );
  for (const t of all) assert.equal(groupForHall(t.hall), t.group);
});
test("C109 J32, J33 and J43 have no catalog occupants or map hit targets", () => {
  for (const day of [1, 2, 3]) {
    for (const code of ["J32", "J33", "J43"]) {
      const cell = plans.e7.tables.find((t) => t.code === code);
      assert.ok(hasTableFootprint(cell, day));
      assert.equal(hitAt(code, day), undefined);
      assert.equal(resolveSpace(code + "a", day), null);
    }
    for (const code of ["J31", "J34", "J42", "J44", "j32"])
      assert.equal(resolveSpace(code, day)?.code, code);
  }
});
test("spaces preserve latin case, full-width labels, sides and day exclusions", () => {
  assert.equal(resolveSpace("東１「ア」１６ａｂ", 3).side, "ab");
  assert.equal(resolveSpace("Ａ-01a", 1).hall, "东7");
  assert.equal(resolveSpace("a01b", 1).hall, "南2");
  for (const [space, d] of [
    ["き01", 2],
    ["イ02", 3],
    ["N01", 3],
    ["O01", 3],
    ["ア89", 1],
    ["め62", 1],
    ["あ16", 2],
  ])
    assert.equal(resolveSpace(space, d), null);
  assert.equal(resolveSpace("東2ア16", 3), null);
});
test("C109 corporate booths use the supplied rectangles on all days", () => {
  const all = Object.values(corporatePlans).flatMap((p) => p.tables);
  assert.equal(all.length, 3);
  assert.equal(new Set(all.map((t) => t.code)).size, 3);
  for (const t of all) {
    const plan = corporatePlans[t.group];
    assert.equal(groupForHall(t.hall), t.group);
    assert.ok(
      t.w > 0 &&
        t.h > 0 &&
        t.x >= t.w / 2 &&
        t.y >= t.h / 2 &&
        t.x + t.w / 2 <= plan.width &&
        t.y + t.h / 2 <= plan.height,
    );
    for (const day of [1, 2, 3]) {
      assert.equal(locate({ ...t, day })?.code, t.code);
      assert.equal(resolveSpace(t.hall + t.space, day)?.code, t.code);
      assert.equal(hitAt(t.code, day)?.code, t.code);
    }
  }
  const large = resolveSpace("企業 西３・４ １１１１", 1);
  assert.equal(large.name, "Example 1111");
  assert.equal(hitAt(large.code, 1, 0.45)?.code, "1111");
  assert.equal(resolveSpace("企业111", 3).group, "s34");
  assert.equal(resolveSpace("1111", 1, "南3·4"), null);
  assert.equal(resolveSpace("1111a", 1), null);
});
test("Circle export retains private note locally, never in default share payload", () => {
  const row = [
    "Circle",
    "100",
    "1",
    "1",
    "1",
    "火",
    "東",
    "カ",
    "23",
    "001",
    "example",
    "example",
    "artist",
    "",
    "https://example.org",
    "private",
    "description",
    "private memo",
    "",
    "",
    "",
    "1",
    "",
    "",
    "",
    "",
  ];
  const text =
    "Header,ComicMarketCD-ROMCatalog,ComicMarket109,UTF-8,Web\r\n" +
    row.join(",");
  const {
    rows: [v],
  } = readFavorites(text);
  assert.equal(v.space, "カ23b");
  assert.equal(v.note, "private memo");
  assert.ok(!JSON.stringify(shareFields(v)).includes("private"));
  assert.throws(() => readFavorites(text.replace("109", "108")));
});

test("C109 exports retain the original columns, CRLF, quotes and Unicode", () => {
  const source =
    "Header,ComicMarketCD-ROMCatalog,ComicMarket109,UTF-8,Web 1.109.1\r\n" +
    'Circle,104416,8,122,25,火,東,シ,52,336,"サークル","kana","artist","","","mail","line, one\r\nline two","memo\r\n2",,,"",0,"","","",""\r\n';
  const { rows } = readFavorites(source);
  assert.equal(writeFavorites(rows), source);
  const b = rows[0];
  const output = writeFavorites([
    { name: "manual" },
    {
      ...b,
      name: "private",
      note: "private",
      circleNote: 'new, "memo"\ncontinued',
      color: 18,
    },
  ]);
  assert.equal(
    output,
    source
      .replace(",8,", ",18,")
      .replace('"memo\r\n2"', '"new, ""memo""\r\ncontinued"'),
  );
  assert.equal(readFavorites(output).rows[0].note, 'new, "memo"\ncontinued');
  assert.equal(b.rawRow[2], "8");
  assert.ok(!JSON.stringify(shareFields(b)).includes("mail"));
});
