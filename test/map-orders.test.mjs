import assert from "node:assert/strict";
import test from "node:test";
import { mapNeighbors } from "../src/mapCuts.js";
import { overlayOrders, personalOrder } from "../src/mapOrders.js";
import { purchasedQuantity } from "../src/shopping.js";

const booth = (id, space = "ケ54a", day = 1) => ({
  id, name: "Circle", day, hall: "东1", space,
});
const item = (id, boothId) => ({ id, boothId, name: "Book", quantity: 3, price: 500 });
const team = { me: { id: "me" }, items: [] };

test("a printed desk without a suffix accepts personal A, retaining B and isolating dates", () => {
  const booths = [booth("a"), booth("b", "ケ54b"), booth("later", "ケ54a", 2)];
  const personal = { booths, items: booths.map((b) => item("order-" + b.id, b.id)) };
  const shared = [booth("today", "ケ54"), booth("tomorrow", "ケ54", 2)];
  const [neighbor] = mapNeighbors(booths, shared, 1);
  assert.equal(neighbor.space, "ケ54b");
  const shown = shared.concat(neighbor);
  const today = overlayOrders(new Map(), team, shown, personal, 1);
  assert.equal(today.size, 2);
  assert.equal(today.get("today")[0][personalOrder].item.id, "order-a");
  assert.equal(today.get(neighbor.id)[0][personalOrder].item.id, "order-b");
  assert.equal(today.get(neighbor.id)[0].boothId, neighbor.id);
  const tomorrow = overlayOrders(new Map(), team, shown, personal, 2);
  assert.equal(tomorrow.size, 1);
  assert.equal(tomorrow.get("tomorrow")[0][personalOrder].item.id, "order-later");
});

test("only my own shared source removes a duplicate, preserving a peer's same-name order with a matching source ID", () => {
  const sent = item("sent", "local"), mine = item("private", "local");
  const personal = { booths: [booth("local")], items: [sent, mine] };
  const shared = [
    { ...item("copy", "group"), requesterId: "me", sourceItem: sent.id },
    { ...item("peer", "group"), requesterId: "other", sourceItem: mine.id },
  ];
  const entries = new Map([["group", shared]]);
  const rows = overlayOrders(entries, { ...team, items: shared }, [booth("group")], personal, 1).get("group");
  assert.equal(rows.length, 3);
  assert.equal(rows.find((row) => row[personalOrder])?.[personalOrder].item, mine);
  assert.deepEqual(rows.filter((row) => !row[personalOrder]), shared);
  assert.equal(entries.get("group").length, 2);
  assert.equal(mine.boothId, "local");
});

test("a completed team booth cannot complete private requests or erase a partial purchase", () => {
  const local = booth("local");
  const items = [item("pending", local.id), { ...item("partial", local.id), purchased: 1 }];
  const displayed = { ...booth("group"), progress: "bought" };
  const rows = overlayOrders(new Map(), team, [displayed], { booths: [local], items }, 1).get("group");
  assert.deepEqual(rows.map((row) => purchasedQuantity(row, displayed)), [0, 1]);
  assert.equal(rows[1][personalOrder].booth, local);
  assert.equal(rows[1][personalOrder].item, items[1]);
  assert.equal(items[0].purchased, undefined);
});

test("a corporate request follows the official exhibitor ID without cached coordinates", () => {
  const company = { id: "corp-1-ms-17", day: 1, boothId: "17", corporate: true, space: "", hall: "" };
  const displayed = [
    { ...company, id: "team-shop", boothId: 17 },
    { ...company, id: "other", boothId: "18" },
    { ...company, id: "next-day", day: 2 },
  ];
  const personal = { booths: [company], items: [item("gift", company.id)] };
  const result = overlayOrders(new Map(), team, displayed, personal, 1);
  assert.deepEqual([...result.keys()], ["team-shop"]);
  assert.equal(result.get("team-shop")[0][personalOrder].booth, company);
});

test("a whole-desk record overlaps one side but cannot cross from A to B", () => {
  for (const [mine, theirs] of [["a", "ab"], ["b", "ab"], ["ab", "a"], ["ab", "b"]]) {
    const local = booth("local", "ケ54" + mine);
    const displayed = booth("shared", "ケ54" + theirs);
    assert.equal(mapNeighbors([local], [displayed], 1).length, 0);
    const merged = overlayOrders(new Map(), team, [displayed], {
      booths: [local], items: [item("private", local.id)],
    }, 1);
    assert.equal(merged.get(displayed.id)[0][personalOrder].booth, local);
  }
  const local = booth("local", "ケ54ab");
  const split = [booth("a"), booth("b", "ケ54b")];
  const [separate] = mapNeighbors([local], split, 1);
  const merged = overlayOrders(new Map(), team, [...split, separate], {
    booths: [local], items: [item("private", local.id)],
  }, 1);
  assert.deepEqual([...merged.keys()], [separate.id]);
});

test("saved map route survives a team booth replacing its personal stop", async () => {
  const { indexedRoutePoints, indexRoutePoints } = await import("../src/mapScene.js");
  const local = booth("local");
  const target = booth("shared");
  const aliases = new Map();
  mapNeighbors([local], [target], 1, new Set(), aliases);
  const end = "b:local-map:local";
  target.routeAliases = aliases.get(target.id).map((id) => "b:local-map:" + id);
  const { pointsById } = indexedRoutePoints([], { start: "main", end, via: [] }, true, 1, null, [target]);
  assert.equal(indexRoutePoints([pointsById.get(end)]).get(end).code, "ケ54");
});
