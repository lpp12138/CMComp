import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Papa from "papaparse";
import { translateFor } from "../src/i18n.js";

test("Korean batch and individual unit prices agree on yen", () => {
  for (const label of ["单价（円）", "单价（日元）"]) {
    assert.equal(translateFor(label, "ko"), "단가(엔)");
  }
  assert.equal(translateFor("单价（円）", "ja"), "単価（円）");
});

test("batch paste accepts Korean yen and existing Japanese yen notation", () => {
  const source = readFileSync(
    new URL("../src/BatchItems.jsx", import.meta.url),
    "utf8",
  );
  const parser = source.slice(
    source.indexOf("function table("),
    source.indexOf("export default function BatchItems"),
  );
  const table = Function("Papa", parser + "\nreturn table;")(Papa);
  for (const unit of ["엔", "円"]) {
    assert.deepEqual(
      table(`상품명\t수량\t단가(${unit})\n책\t2\t1,200 ${unit}`),
      [{ name: "책", quantity: "2", price: "1200" }],
    );
  }
  assert.throws(() => table("상품명\t수량\t단가(원)\n책\t2\t1200"));
  assert.throws(() => table("책\t2\t1200원"));
});
