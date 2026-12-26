import "./company-fixture.mjs";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { validateTable } from "../src/cloudValidation.js";
import { dailyBudget, orderLines, settlement } from "../src/shopping.js";
import { personalApi } from "../src/personal.js";
import { purchaseRows, purchaseCsv } from "../src/purchaseExport.js";
import { yen } from "../src/client.js";

const max = Number.MAX_SAFE_INTEGER;
const booth = { id: "b", day: 1, name: "圈", hall: "东1", space: "ア-01a" };
const item = { boothId: "b", name: "书", requesterId: "a", quantity: 1, price: max };
const table = (items) => ({ booths: [booth], members: [{ id: "a" }], items });

test("reject unsafe products and unsafe sums, allow the exact upper bound", () => {
  validateTable(table([{ ...item, price: max - 1 }, { ...item, price: 1 }]));
  for (const items of [
    [{ ...item, quantity: 3 }],
    [item, { ...item, price: 2 }],
  ]) {
    assert.throws(() => validateTable(table(items)), { status: 400 });
  }
});

test("an overflowing old order never shows a rounded balance or CSV amount", async () => {
  const t = table([{ ...item, quantity: 3, purchased: 1 }]);
  const [member] = settlement(t, 1).members;
  assert.equal(member.amount, max);
  assert.ok(Number.isNaN(member.plan));
  assert.equal(dailyBudget("0", member), null);
  assert.ok(Number.isNaN(orderLines(t.items, booth, "", false).outstanding));
  assert.equal(yen(member.plan), yen(max * 3));
  assert.doesNotMatch(yen(max * 3), /[0-9]|NaN/);
  const csv = await purchaseCsv(purchaseRows(t, 1), (s) => s).text();
  assert.ok(csv.includes(String(max)));
  assert.ok(!csv.includes(String(max * 3)));
  const bought = table([item, { ...item, price: 2 }]);
  bought.booths = [{ ...booth, progress: "bought" }];
  assert.ok(Number.isNaN(settlement(bought, 1).members[0].amount));
});

test("personal batch and edits reject overflowing totals atomically", async () => {
  const { id: boothId } = await personalApi("booths", "POST", booth);
  await assert.rejects(personalApi("items/batch", "POST", {
    boothId, rows: [item, { ...item, price: 2 }],
  }));
  assert.equal((await personalApi("team")).items.length, 0);
  const { id } = await personalApi("items", "POST", { ...item, boothId });
  await assert.rejects(personalApi("items/" + id, "PATCH", { quantity: 3 }));
  const backup = await personalApi("backup");
  backup.workspace.items[0].quantity = 3;
  await assert.rejects(personalApi("restore", "POST", backup), /金额超限/);
  assert.equal((await personalApi("team")).items[0].quantity, 1);
});
