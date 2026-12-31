import { personalOrder } from "../src/mapOrders.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformWithOxc } from "vite";
import { purchaseAction, purchasedQuantity } from "../src/shopping.js";

test("1,000 purchase rows use grouped booths and one member index, preserving purchase and edit targets", async (ctx) => {
  const source = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
  const start = source.indexOf("const purchaseMemberNames =");
  const end = source.indexOf("function empty()", start);
  assert.ok(start >= 0 && end > start);
  const { code } = await transformWithOxc(
    source.slice(start, end),
    "purchase.jsx", { jsx: { runtime: "classic" } },
  );
  let memberReads = 0, boothReads = 0;
  const members = Array.from({ length: 1000 }, (_, k) => ({
    get id() { memberReads++; return k; }, name: "member-" + k,
  }));
  const booths = members.map((_, k) => ({
    get id() { boothReads++; return k; }, progress: k % 2 ? "bought" : "new",
  }));
  const items = booths.map((_, k) => ({
    id: "item-" + k, requesterId: k, boothId: k, name: "book-" + k,
    quantity: 3, price: 100, purchased: k === 996 ? 1 : k === 997 ? 0 : null,
  }));
  const writes = [], edits = [], pending = [];
  const logs = [];
  const env = {
    personalOrder,
    day: 1, page: "map", mode: "team",
    logDetail: (event, fields) => logs.push([event, fields]),
    React, t: { members, booths, me: { id: -1 } }, fromList: { current: false }, purchasedQuantity, tr: String, yen: String,
    isLocal: false, viewGit: false, canBuy: true, busy: false, modal: "detail",
    Circle: "i", CheckCircle2: "i", CircleMinus: "i", Pencil: "i",
    purchaseAction, purchaseHistory: new Map(), team: true,
    run: (fn) => pending.push(fn()), load: async () => {}, open: () => {},
    writeWorkspace: async (...args) => writes.push(args), setEdit: (i) => edits.push(i),
    select: (id) => edits.push(id), need: () => {},
  };
  // Exercise the same row callbacks as the team cards, orders and booth detail.
  const callbacks = [...source.matchAll(/\.map\((purchase|\(i\) => purchase\(i, \w+(?:, true)?\))\)/g)].map((m) => m[1]);
  assert.equal(callbacks.length, 3);
  const makeRenderers = new Function(...Object.keys(env), code +
    `\nreturn [v => (${callbacks[0]}), booth => (${callbacks[1]}), b => (${callbacks[2]})];`);
  let rows;
  function Orders() {
    const renderers = makeRenderers(...Object.values(env));
    rows = items.map((i, k) => renderers[k % 3](booths[k])(i));
    return rows;
  }
  const html = renderToStaticMarkup(React.createElement(Orders));
  assert.equal(html.match(/<article/g).length, 1000);
  assert.match(html, /member-999 · book-999 · 已购 3\/3/);
  ctx.diagnostic(JSON.stringify({ memberReads, boothReads }));
  const buttons = (k) => rows[k].props.children.filter((node) => node.type === "button");
  assert.equal(buttons(996)[0].props["aria-pressed"], "mixed");
  for (const k of [996, 997, 998, 999]) buttons(k)[0].props.onClick();
  await Promise.all(pending);
  assert.deepEqual(writes, [3, null, 3, 0].map((purchased, k) =>
    ["items/item-" + (996 + k), "PATCH", { purchased }]));
  assert.deepEqual(logs, [3, 3, 3, 0].map((purchased, k) =>
    ["purchase.toggle", {
      ref: "item-" + (996 + k), day: 1, page: "map", mode: "team",
      purchased, quantity: 3, success: true,
    }]));
  buttons(997)[1].props.onClick();
  assert.deepEqual(edits, [items[997], 997]);
  assert.equal(memberReads, 1000);
  assert.equal(boothReads, 1); // Only the edit handler needs the booth ID.
});
