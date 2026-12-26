import test from "node:test";
import assert from "node:assert/strict";
import * as shopping from "../src/shopping.js";

function recognize(price, limit = price) {
  return shopping.recognizedRows(JSON.stringify([{ name: "本", price, limit }]))[0];
}

test("OCR accepts integer strings within form bounds, preserving explicit zero", () => {
  assert.deepEqual(recognize("00500", "2"), recognize(500, 2));
  assert.equal(recognize("0").price, "0");
  assert.equal(recognize("0").limit, "");
  assert.equal(recognize("1000000000").price, "1000000000");
  assert.equal(recognize("9999").limit, "9999");
  assert.equal(recognize("10000").limit, "");
  for (const value of [
    "", " ", "-1", "+1", "1e2", "0x10", "2.0", "1円", "1,000",
    "1000000001", 1000000001, 0.5, true, null, [1], {},
  ]) {
    assert.equal(recognize(value).price, "");
    assert.equal(recognize(value).limit, "");
  }
});

test("batch preview distinguishes missing, free and partially priced orders", () => {
  const unknown = recognize(null);
  const free = recognize("0");
  const paid = { ...recognize("500", "1"), quantity: "2" };
  assert.deepEqual(shopping.batchPrices([unknown]), { total: null, missing: 1 });
  assert.deepEqual(shopping.batchPrices([free]), { total: 0, missing: 0 });
  assert.deepEqual(shopping.batchPrices([paid, unknown, free]), {
    total: 1000,
    missing: 1,
  });
});
