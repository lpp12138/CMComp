import assert from "node:assert/strict";
import test from "node:test";
import Papa from "papaparse";
import { purchaseCsv } from "../src/purchaseExport.js";

test("purchase CSV protects formula-like text while retaining numeric cells", async () => {
  const rows = ["=1+2\nnote", "+3", "-4", "@name", "\t5", "\r6", "\n7"].map(
    (name) => ({ name, price: 1200, quantity: 2, spent: 0 }),
  );
  const csv = await purchaseCsv(rows, (s) => s).text();
  const { data, errors } = Papa.parse(csv, { header: true });
  assert.deepEqual(errors, []);
  assert.deepEqual(
    data.map((r) => r.物品名称),
    rows.map((r) => "'" + r.name),
  );
  assert.equal(data[0]["单价（円）"], "1200");
  assert.equal(data[0].需求数量, "2");
  assert.equal(data[0].已购金额, "0");
});
