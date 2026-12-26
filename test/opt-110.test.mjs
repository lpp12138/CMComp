import test from "node:test";
import assert from "node:assert/strict";
import { parseRows } from "../src/client.js";

test("both imports preserve header-like names in the first data row", () => {
  for (const catalog of [false, true]) {
    for (const name of [
      "Name",
      "社团名",
      "サークル名",
      "Circle name",
      "社團名",
      "서클명",
    ]) {
      const rows = parseRows(`${name},1,西1,A-01a\nOther,2,東1,B-02b`, catalog);
      assert.deepEqual(
        rows.map((row) => row.name),
        [name, "Other"],
      );
      assert.equal(rows[0].marked, !catalog);
    }
  }
});

test("localized import templates and Name/Day accept CSV and TSV", () => {
  for (const header of [
    " Name , DAY ",
    "社团名,天数",
    "サークル名,参加日",
    "Circle name,Day",
    "社團名,天數",
    "서클명,참가일",
  ]) {
    for (const delimiter of [",", "\t"]) {
      const text = `${header},Hall,Space\nName,1,西1,A-01a`.replaceAll(
        ",",
        delimiter,
      );
      const rows = parseRows(text);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].name, "Name");
      assert.equal(rows[0].day, 1);
    }
  }
});

test("invalid days on header-like names still report the first row", () => {
  assert.throws(
    () => parseRows("Name,?,西1,A-01a\nOther,2,東1,B-02b"),
    /第 1 条/,
  );
});
