import { test } from "node:test";
import assert from "node:assert/strict";
import { purchaseAnchors, purchaseTablesForArea } from "../src/purchaseAnchors.js";
import { mapPurchaseRows, personalOrder } from "../src/mapOrders.js";

test("live team labels separate submitters and private orders without attributing them to the buyer", () => {
  const booth = { id: "a", space: "ケ54a", x: 0, y: 0, progressBy: "Buyer" };
  const members = [{ id: "self", name: "Ann" }, { id: "b", name: "Ben" }];
  const item = { boothId: "a", name: "本", bundle: "特典", requesterId: "self", quantity: 1 };
  const entries = new Map([["a", [
    item,
    { ...item, requesterId: "b", quantity: 2 },
    { ...item, quantity: 3 },
    { ...item, [personalOrder]: { item, booth } },
  ]]]);
  const lines = (rows) => purchaseAnchors({
    camera: { x: 0, y: 0, k: 1 },
    size: { w: 320, h: 600 },
    paper: { ratio: 1, booths: [booth] },
    layers: {},
    rows,
  })[0].lines;
  assert.deepEqual(lines(mapPurchaseRows([booth], entries, members, "个人版")), [
    "Ann · 本 · 特典 ×4", "Ben · 本 · 特典 ×2", "个人版 · 本 · 特典 ×1",
  ]);
  const namesakes = members.map((m) => ({ ...m, name: "Tom" }));
  assert.deepEqual(lines(mapPurchaseRows([booth], entries, namesakes, "个人版")), [
    "Tom · 本 · 特典 ×4", "Tom · 本 · 特典 ×2", "个人版 · 本 · 特典 ×1",
  ]);
  assert.deepEqual(lines(mapPurchaseRows([booth], entries, null)), ["本 · 特典 ×7"]);
  assert.deepEqual(lines([{ ...item, requester: "Ann" }, { ...item, requester: "Ben" }]), ["本 · 特典 ×2"]);
});

test("desk labels separate sides, combine identical requests and exclude filtered booths", () => {
  const data = {
    camera: { x: 0, y: 0, k: 10 },
    size: { w: 400, h: 200 },
    layers: { colors: true },
    tables: [{ x: 0, y: 0, w: 4, h: 4, code: "ケ54", cell: {} }],
    marked: new Map([
      [
        "ケ54",
        [
          { id: "b", color: 5, space: "ケ54b", day: 1 },
          { id: "a", space: "ケ54a", day: 1 },
        ],
      ],
    ]),
    rows: [
      { boothId: "a", name: "本", quantity: 2 },
      { boothId: "a", name: "本", quantity: 1 },
      { boothId: "b", name: "本", bundle: "特典", quantity: 1 },
      { boothId: "other", name: "別", quantity: 9 },
    ],
  };
  assert.deepEqual(purchaseAnchors(data), [
    {
      id: "a",
      color: "#695ddf",
      x: 190,
      y: 100,
      halfW: 10,
      halfH: 20,
      title: "ケ54a",
      lines: ["本 ×3"],
    },
    {
      id: "b",
      color: "#00afad",
      x: 210,
      y: 100,
      halfW: 10,
      halfH: 20,
      title: "ケ54b",
      lines: ["本 · 特典 ×1"],
    },
  ]);
  assert.deepEqual(
    purchaseAnchors({ ...data, camera: { ...data.camera, x: 60 } }),
    [],
  );
});

test("live purchase labels follow the current area without changing the overview", () => {
  const tables = [
    {group:"e123",code:"E01",x:-8,y:0,w:2,h:2,cell:{hall:"东1"}},
    {group:"e123",code:"E02",x:-3,y:0,w:2,h:2,cell:{hall:"东2"}},
    {group:"e7",code:"W01",x:8,y:0,w:2,h:2,cell:{hall:"东7"}},
  ];
  const marked = new Map(tables.map(t => [t.code,[{id:t.code,space:t.code,day:3}]]));
  const rows = tables.map(t => ({boothId:t.code,name:"book",quantity:1}));
  const data = {camera:{x:0,y:0,k:10},size:{w:400,h:200},marked,layers:{},rows,live:true};
  const visible = (group,hall,camera=data.camera) => purchaseAnchors({
    ...data,camera,tables:purchaseTablesForArea(tables,group,hall),
  }).map(a => a.id);
  assert.deepEqual(visible("e123"),["E01","E02"]);
  assert.deepEqual(visible("e123","东1"),["E01"]);
  assert.deepEqual(visible("e7"),["W01"]);
  assert.deepEqual(visible("all"),["E01","E02","W01"]);
  assert.deepEqual(visible(undefined),["E01","E02","W01"]);
  assert.deepEqual(visible("e123",null,{x:10,y:0,k:40}),[]);
  assert.deepEqual(visible("e7",null,{x:8,y:0,k:40}),["W01"]);
});
