import test from "node:test";
import assert from "node:assert/strict";

import { refreshed } from "../src/gitSync.js";
import { cloudEdit, shareAction } from "../src/teamCloud.js";
for (const kind of ["github", "sheets"])
  for (const manual of [false, true]) {
    test(
      kind +
        " " +
        (manual ? "manual" : "automatic") +
        " withdrawal retains a purchase moved from A to B",
      () => {
        const a = { id: "a", day: 1, hall: "东1", space: "A01", name: "A" };
        const b = { ...a, id: "b", space: "A02", name: "B" };
        const personal = {
          event: "C109",
          items: [
            { id: "book", boothId: "a", name: "Book", quantity: 2, price: 500 },
          ],
        };
        let c = { kind, repo: "demo", client: { login: "me" }, records: [] };
        function edit(path, method, data) {
          const { table } = cloudEdit(c, path, method, data);
          c = refreshed(c, [{ login: "me", table }]);
          return table;
        }
        const orig = shareAction(b, personal);
        edit("share", "POST", shareAction(a, personal));
        edit("share", "POST", orig);
        edit("items/" + c.team.items[0].id, "PATCH", {
          boothId: c.team.booths.find((v) => v.name === "B").id,
          purchased: 1,
        });
        const remove = shareAction(b, personal, true);
        if (!manual) remove.previous = orig.items;
        const result = edit("share", "POST", remove);
        assert.deepEqual(
          result.items.map((i) => [i.id, i.purchased]),
          [["book", 1]],
        );
      },
    );
  }
