import assert from "node:assert/strict";
import test from "node:test";
import {
  purchaseAction,
  purchasedQuantity,
  settlement,
} from "../src/shopping.js";

for (const progress of ["pending", "bought"]) {
  test(
    "undo restores partial purchases and settlement on " + progress + " booths",
    () => {
      const booth = { id: "b", day: 1, progress };
      const item = {
        id: "i",
        boothId: "b",
        requesterId: "m",
        quantity: 5,
        purchased: 2,
        price: 500,
      };
      const team = { booths: [booth], members: [{ id: "m" }], items: [item] };
      const amount = () => settlement(team, 1).members[0].amount;
      const done = purchaseAction(item, booth);
      item.purchased = done.purchased;
      assert.equal(purchasedQuantity(item, booth), 5);
      assert.equal(amount(), 2500);
      const undo = purchaseAction({ ...item }, booth, done.previous);
      assert.equal(undo.restore, true);
      item.purchased = undo.purchased;
      assert.equal(purchasedQuantity(item, booth), 2);
      assert.equal(amount(), 1000);
    },
  );

  test(
    "full purchase without matching history clears on " + progress + " booths",
    () => {
      const booth = { id: "b", progress };
      const item = { id: "i", boothId: "b", purchased: 2, quantity: 5 };
      const done = purchaseAction(item, booth);
      item.purchased = done.purchased;
      for (const [row, previous] of [
        [item, undefined],
        [{ ...item, id: "other" }, done.previous],
        [{ ...item, quantity: 3, purchased: 3 }, done.previous],
      ]) {
        const clear = purchaseAction(row, booth, previous);
        assert.equal(clear.restore, false);
        assert.equal(
          purchasedQuantity({ ...row, purchased: clear.purchased }, booth),
          0,
        );
      }
    },
  );
}
