import test from "node:test";
import assert from "node:assert/strict";
import { mapRequest } from "../src/catalogRequest.js";

test("map requests normalize block width while retaining printed case", () => {
  const input = { day: 1, spaces: ["Ａ01a", "A１b", "ａ02", "B03"], tiles: true };
  for (const [printed, block, desk] of [
    ["Ａ", "A", "A01"],
    ["ａ", "a", "a02"],
  ]) {
    const target = mapRequest({ ...input, block: printed });
    assert.deepEqual(target, mapRequest({ ...input, block }));
    assert.deepEqual(target.spaces, [desk]);
    assert.deepEqual(target.tileSpaces, ["A01", "a02", "B03"]);
    assert.equal(new URL(target.url).searchParams.get("block"), printed);
  }
  assert.equal(mapRequest({ day: 1, block: "ａ", spaces: ["Ａ01a"] }), null);
});

test("map profile requests normalize half-width kana and allow inferred blocks", () => {
  const input = { day: 2, spaces: ["ガ０５a"], profileId: "456" };
  assert.deepEqual(mapRequest({ ...input, block: "ｶﾞ" }), mapRequest(input));
});
