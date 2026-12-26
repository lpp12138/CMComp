import assert from "node:assert/strict";
import test from "node:test";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import { useOrderView } from "../src/useOrderView.js";

test("order filtering survives modal toggles and responds to all filter inputs", () => {
  let visits = 0;
  const groups = Array.from({ length: 1000 }, (_, i) => ({
    booth: { name: "Circle" + i },
    rows: [
      {
        get quantity() {
          visits++;
          return 2;
        },
        name: "Book",
        price: 500,
        purchased: 1,
      },
      { name: "Poster", price: 100, quantity: 1, purchased: 1 },
    ],
  }));
  const frames = [
    [2, groups, "", false, ""],
    [2, groups, "", false, "摊位详情"],
    [2, groups, "", false, ""],
    [2, groups, " ＰＯＳＴＥＲ ", false, ""],
    [2, groups, " ＰＯＳＴＥＲ ", true, ""],
    [2, groups, "Circle999", true, ""],
    [2, groups.slice(0, 1), "Circle999", true, ""],
    [0, groups, "", false, ""],
    [2, groups, "", false, ""],
  ];
  const results = [];
  function Orders() {
    const [step, advance] = useState(0);
    const [page, data, query, remaining, modal] = frames[step];
    const view = useOrderView(page, data, query, remaining);
    results.push({ view, visits });
    if (step + 1 < frames.length) advance(step + 1);
    return modal;
  }
  renderToString(createElement(Orders));
  assert.ok(results[0].visits >= 1000);
  for (const step of [1, 2]) {
    assert.equal(results[step].visits, results[0].visits);
    assert.equal(results[step].view, results[0].view);
  }
  const shown = results.map(({ view }) => view.shownOrders);
  assert.equal(shown[3][0].rows[0].name, "Poster");
  assert.equal(shown[3][0].units, 1);
  assert.equal(shown[5][0].outstanding, 500);
  assert.deepEqual(shown.map((rows) => rows.length), [
    1000, 1000, 1000, 1000, 0, 1, 0, 0, 1000,
  ]);
  assert.equal(results[7].visits, results[6].visits);
});
