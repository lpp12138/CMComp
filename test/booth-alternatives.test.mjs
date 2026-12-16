import assert from "node:assert/strict";
import test from "node:test";
import { boothQuery } from "../src/discovery.js";
import {
  boothAlternatives,
  boothTargets,
  queryForTarget,
} from "../src/boothSearch.js";
import { plans, available } from "../src/layout.js";

test("exact, romanized and alternate blocks are separate, filtered by hall, day and side", () => {
  const primary = (s) => boothTargets(boothQuery(s)).map(queryForTarget);
  const alternatives = (s) =>
    boothAlternatives(boothQuery(s)).map(queryForTarget);
  assert.deepEqual(primary("东 K36a"), [
    "1日目(火)東7「K」36a",
    "2日目(水)東7「K」36a",
    "3日目(木)東7「K」36a",
  ]);
  assert.deepEqual(alternatives("东 K36a"), []);
  assert.deepEqual(primary("火 東イ29b"), ["1日目(火)東1「イ」29b"]);
  assert.deepEqual(alternatives("火 東イ29b"), ["1日目(火)東7「I」29b"]);
  assert.deepEqual(primary("火 东 i29"), [
    "1日目(火)東1「イ」29",
    "1日目(火)東7「I」29",
  ]);
  assert.deepEqual(alternatives("火 东 i29"), []);
  assert.deepEqual(primary("水 東ＫＥ54"), ["2日目(水)東1「ケ」54"]);
  assert.deepEqual(primary("水 西Ke26"), ["2日目(水)西2「け」26"]);
  assert.deepEqual(alternatives("水 ケ26"), ["2日目(水)西2「け」26"]);
  assert.deepEqual(alternatives("木 東イ29"), ["3日目(木)東7「I」29"]);
  assert.deepEqual(alternatives("金 東イ29"), []);
  assert.deepEqual(alternatives("火 i29a"), [
    "1日目(火)西2「い」29a",
    "1日目(火)東1「イ」29a",
    "1日目(火)東7「I」29a",
  ]);
  assert.deepEqual(alternatives("火 東1 I29a"), ["1日目(火)東1「イ」29a"]);
  assert.equal(boothQuery("KE54"), null);
  assert.deepEqual(boothQuery("ke 15b").codes, ["け15", "ケ15"]);
  assert.equal(boothQuery("ke 15b").side, "b");
  assert.equal(boothQuery("东 CAT29"), null);
});

test("printed addresses identify only their own table for all C109 blocks", () => {
  for (const plan of Object.values(plans)) {
    const blocks = new Set();
    for (const table of plan.tables) {
      if (blocks.has(table.block) || !available(table, 1)) continue;
      blocks.add(table.block);
      const { code, block, hall } = table;
      const target = { day: 1, code, block, hall, side: "ab" };
      const query = queryForTarget(target);
      assert.deepEqual(boothTargets(boothQuery(query)), [target], query);
    }
  }
});
