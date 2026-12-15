import test from "node:test";
import assert from "node:assert/strict";
import { settlement, recognizedRows } from "../src/shopping.js";
test("partial purchases and limits keep member totals independent", () => {
  const t = {
    members: [{ id: "a" }, { id: "b" }],
    booths: [
      { id: 1, day: 1, progress: "bought" },
      { id: 2, day: 2 },
    ],
    items: [
      {
        boothId: 1,
        name: "book",
        quantity: 2,
        purchased: 1,
        price: 500,
        requesterId: "a",
        limit: 2,
      },
      { boothId: 1, name: "book", quantity: 2, price: 500, requesterId: "b" },
    ],
  };
  const { members, products } = settlement(t, 1);
  assert.deepEqual(
    members.map((m) => m.amount),
    [500, 1000],
  );
  assert.equal(products.length, 1);
  assert.equal(products[0].total, 4);
  assert.equal(products[0].count, 3);
  assert.equal(settlement(t, 2).products.length, 0);
});
test("vision results stay drafts, an unknown price requires manual confirmation", () => {
  const rows = recognizedRows(
    '~~~json\n[{"name":"新刊","price":null},{"name":"セット","price":1000,"limit":2}]\n~~~',
  );
  assert.equal(rows[0].price, "");
  assert.equal(rows[1].limit, "2");
  assert.throws(() => recognizedRows("[]"));
});
