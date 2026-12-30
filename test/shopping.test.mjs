import test from "node:test";
import assert from "node:assert/strict";
import { dailyBudget, orderProgress, settlement, recognizedRows } from "../src/shopping.js";

test("order completion follows purchased quantities without changing the booth default", () => {
  const done = { quantity: 2, purchased: 2 };
  const inherited = { quantity: 1 };
  const partial = { quantity: 2, purchased: 1 };
  for (const progress of ["pending", "queued", "other", "bought"]) {
    const booth = Object.freeze({ progress });
    const open = progress === "bought" ? "pending" : progress;
    assert.equal(orderProgress(booth, []), progress);
    assert.equal(orderProgress(booth, [done]), "bought");
    assert.equal(orderProgress(booth, [done, inherited]), progress);
    assert.equal(orderProgress(booth, [done, partial]), open);
    assert.equal(orderProgress(booth, [{ ...inherited, purchased: 0 }]), open);
  }
});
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

test("only my purchases excludes other requests and their limits from settlement", () => {
  const t = {
    me: { id: "a" },
    members: [{ id: "a" }, { id: "b" }],
    booths: [{ id: 1, day: 1, progress: "bought" }],
    items: [
      {
        boothId: 1,
        requesterId: "a",
        name: "Book",
        price: 300,
        quantity: 3,
        purchased: 0,
        limit: 3,
      },
      {
        boothId: 1,
        requesterId: "b",
        name: "Book",
        price: 300,
        quantity: 1,
        limit: 1,
      },
      { boothId: 1, requesterId: "b", name: "Badge", price: 100, quantity: 1 },
    ],
  };
  const mine = settlement(t, 1, true);
  assert.deepEqual(mine.members, [{ id: "a", plan: 900, amount: 0, count: 0 }]);
  assert.equal(mine.products.length, 1);
  const [book] = mine.products;
  assert.deepEqual([book.count, book.total, book.limit], [0, 3, 3]);
  const team = settlement(t, 1);
  assert.equal(team.products.length, 2);
  assert.equal(team.products[0].limit, 1);
  assert.equal(team.products[0].count, 1);
});
test("budget distinguishes actual spend, planned shortfall, zero and unset", () => {
  const member = { plan: 1500, amount: 500 };
  assert.equal(dailyBudget("", member), null);
  assert.deepEqual(dailyBudget("0", member), {
    remaining: -500,
    shortfall: 1500,
  });
  assert.deepEqual(dailyBudget("1000", member), {
    remaining: 500,
    shortfall: 500,
  });
  assert.deepEqual(dailyBudget("1500", member), {
    remaining: 1000,
    shortfall: 0,
  });
});
