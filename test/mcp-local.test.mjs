import test from "node:test";
import assert from "node:assert/strict";
import { dispatchTool } from "../src/agent.js";

const base = {
  name: "庭園",
  author: "作者",
  marked: true,
  day: 1,
  hall: "東７ホール",
  space: "A01a",
  rawRow: { 9: "234" },
};
function workspace() {
  return {
    isLocal: true,
    writable: false,
    preferences: { include: "水彩", colors: [2], exclude: "再録" },
    t: {
      event: "C110",
      name: "test",
      booths: [
        { ...base, id: "otherDay", day: 2, description: "水彩" },
        {
          ...base,
          id: "cached",
          marked: false,
          catalog: true,
          description: "水彩",
        },
        { ...base, id: "hidden", description: "水彩 再録" },
        {
          ...base,
          id: "notes",
          circleNote: "水彩 private-note",
          priority: 1,
          color: 2,
          menuUrl: "https://example.org/post",
        },
        {
          ...base,
          id: "items",
          marked: false,
          catalog: true,
          imageUrl: "/media/private.jpg",
        },
        { ...base, id: "alt", description: "透明水彩", progress: "queued" },
        { ...base, id: "plain", name: "Stone", progress: "bought" },
      ],
      items: [{ boothId: "items", name: "Watercolor private-item" }],
    },
  };
}
const ids = (response) => response.results.map((row) => row.id);
test("local MCP alias and negative filters apply before paging, without disclosing matched notes or purchases", async () => {
  const ctx = workspace();
  const before = structuredClone(ctx);
  const args = {
    query: "WATERCOLOR",
    aliases: ["水彩", "水彩"],
    day: 1,
    hall: "东7",
    genre: "東方Project",
    exclude: "別冊、再録",
    limit: 1,
  };
  const page = (offset) =>
    dispatchTool("search_circles", { ...args, offset }, ctx);
  const first = await page(0);
  assert.equal(first.total, 3);
  assert.equal(first.nextOffset, 1);
  assert.deepEqual(ids(first), ["items"]);
  assert.deepEqual(first.results[0].match, {
    query: "WATERCOLOR",
    fields: ["item"],
  });
  assert.equal(first.results[0].hasImage, true);
  const next = await page(first.nextOffset);
  assert.equal(next.offset, 1);
  assert.deepEqual(ids(next), ["notes"]);
  assert.equal(next.results[0].menuUrl, "https://example.org/post");
  assert.deepEqual(next.results[0].match, {
    query: "水彩",
    fields: ["circleNote"],
  });
  assert.doesNotMatch(JSON.stringify([first, next]), /private/);
  const last = await page(next.nextOffset);
  assert.deepEqual(ids(last), ["alt"]);
  assert.equal(last.nextOffset, null);
  assert.equal((await page(9)).nextOffset, null);
  assert.deepEqual(ctx, before);
});
test("strict local recommendations preserve preference evidence, honor opt-outs and allow zero results", async () => {
  const ctx = workspace();
  const read = (extra = {}) =>
    dispatchTool("recommend_circles", { day: 1, ...extra }, ctx);
  const all = await read();
  assert.equal(all.total, 4);
  assert.equal(all.matchedTotal, 2);
  assert.deepEqual(ids(await read({ matchedOnly: true })), ["notes", "alt"]);
  assert.deepEqual(all.results[0].preferenceMatches, [
    { term: "水彩", fields: ["circleNote"] },
  ]);
  assert.deepEqual(all.results[0].reasons, ["水彩", "偏好色 2"]);
  assert.deepEqual(ids(await read({ exclude: "透明", matchedOnly: true })), [
    "notes",
  ]);
  assert.deepEqual(
    ids(
      await read({
        hasMenu: true,
        hasImage: false,
        marked: true,
        progress: "pending",
        priority: 1,
        color: 2,
      }),
    ),
    ["notes"],
  );
  assert.deepEqual(ids(await read({ marked: false, hasImage: true })), [
    "items",
  ]);
  assert.deepEqual(
    ids(await read({ priority: 0, hasMenu: false, progress: "queued" })),
    ["alt"],
  );
  assert.deepEqual(ids(await read({ matchedOnly: true, marked: false })), []);
  ctx.preferences = {};
  assert.deepEqual(ids(await read({ matchedOnly: true })), []);
});
test("local MCP resolves weekday addresses against the connected event and rejects empty alternatives", async () => {
  const ctx = workspace();
  const read = (args) => dispatchTool("search_circles", args, ctx);
  assert.deepEqual(ids(await read({ query: "日曜日 東7 A01a" })), ["otherDay"]);
  assert.deepEqual(ids(await read({ query: "火曜日 東7 A01a" })), []);
  assert.deepEqual(ids(await read({ aliases: ["Stone"], hall: "東館" })), [
    "plain",
  ]);
  assert.deepEqual(ids(await read({ hall: "南" })), []);
  await assert.rejects(read({ aliases: Array(9).fill("Stone") }));
  await assert.rejects(read({ query: "nonexistent", aliases: ["、"] }));
  await assert.rejects(read({ priority: 2 }));
});
