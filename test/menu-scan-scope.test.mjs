import test from "node:test";
import assert from "node:assert/strict";
import { menuScope, scanMenusAI } from "../src/menuSearch.js";

test("filters narrow a single-circle menu scan without widening it to other booths", () => {
  const booths = [
    { id: 1, marked: true },
    { id: 2, imageUrl: "saved" },
    { id: 3, marked: true },
  ];
  const scope = (filters) =>
    menuScope(booths, { circleId: "2", ...filters }).scope;
  assert.deepEqual(scope({}), [booths[1]]);
  assert.deepEqual(scope({ marked: true }), []);
  assert.deepEqual(scope({ missing: true }), []);
  assert.deepEqual(scope({ marked: true, missing: true, circleId: "1" }), [
    booths[0],
  ]);
  assert.deepEqual(scope({ marked: true, circleId: "" }), [
    booths[0],
    booths[2],
  ]);
});

test("failed profile reads remain retryable while successful empty reads are cached", async () => {
  const booths = ["retryfirst", "retrysecond"].map((handle, id) => ({
    id,
    socialUrl: "https://x.com/" + handle,
  }));
  const searches = [];
  let reads = 0;
  const run = async () =>
    (
      await scanMenusAI(
        booths,
        "C109",
        {
          base: "https://api.deepseek.com/v1",
          key: "fixture",
          model: "deepseek-v4-pro",
        },
        undefined,
        async (_, body) => {
          searches.push(body.handles);
          return [];
        },
        async (targets) => {
          if (++reads === 1) throw Error("offline");
          return targets.map(({ id }) => ({
            id,
            candidates: [],
            status: reads === 2 && id === 1 ? "blocked" : "empty",
          }));
        },
      )
    ).map((row) => row.status);
  assert.deepEqual(await run(), ["incomplete", "incomplete"]);
  assert.deepEqual(await run(), ["empty", "incomplete"]);
  assert.deepEqual(await run(), ["empty", "empty"]);
  assert.deepEqual(await run(), ["empty", "empty"]);
  assert.deepEqual(searches, [["retryfirst", "retrysecond"]]);
  assert.equal(reads, 3);
});
