import assert from "node:assert/strict";
import test from "node:test";
import { refreshed } from "../src/gitSync.js";
import { cloudEdit, shareAction } from "../src/teamCloud.js";

for (const kind of ["github", "sheets"]) {
  test(
    kind + " re-sharing after moving an item preserves the move exactly once",
    () => {
      const a = { id: "a", day: 1, hall: "东1", space: "A01", name: "A" };
      const b = { ...a, id: "b", space: "A02", name: "B" };
      const item = {
        id: "book",
        boothId: a.id,
        name: "Book",
        quantity: 2,
        price: 500,
      };
      const personal = { event: "C109", items: [item] };
      const original = shareAction(a, personal);
      let connection = {
        kind,
        repo: "demo",
        client: { login: "me" },
        records: [],
      };
      function edit(path, method, data) {
        const { table } = cloudEdit(connection, path, method, data);
        connection = refreshed(connection, [{ login: "me", table }]);
        return table.items;
      }
      edit("share", "POST", original);
      edit("share", "POST", shareAction(b, personal));
      edit("items/" + connection.team.items[0].id, "PATCH", {
        boothId: connection.team.booths.find((row) => row.name === "B").id,
        purchased: 1,
      });
      item.quantity = 3;
      const expected = [{ ...item, boothId: b.id, purchased: 1 }];
      const update = { ...shareAction(a, personal), previous: original.items };
      for (let n = 0; n < 2; n++)
        assert.deepEqual(edit("share", "POST", update), expected);
      assert.deepEqual(
        edit("share", "POST", { ...shareAction(b, personal), previous: [] }),
        expected,
      );
      assert.deepEqual(
        edit("share", "POST", shareAction(a, personal, true)),
        expected,
      );
    },
  );
}
