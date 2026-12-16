import { test } from "node:test";
import assert from "node:assert/strict";
import { islandView } from "../src/mapIslands.js";
import { contains, desks, visibleTables } from "../src/venueData.js";
import { available } from "../src/layout.js";

test("nearby desks follow physical distance including diagonals across numbered rows", () => {
  const marked = new Map([
    ["D12", [{ catalog: true }, { catalog: true, marked: true }]],
    ["A01", [{ catalog: true }]],
  ]);
  for (const [radius, expected] of [
    [0, ["D12"]],
    [1, ["D11", "D12", "D37", "D38"]],
    [2, ["D10", "D11", "D12", "D37", "D38", "D39"]],
  ]) {
    assert.deepEqual(islandView(1, 1, marked, radius).codes, new Set(expected));
  }
});

test("manual, shopping and shared marks count, absent desks and other floors do not", () => {
  const marked = new Map([
    ["き01", [{}]],
    ["A01", [{ catalog: true, hasItems: true }]],
    ["a01", [{ catalog: true, team: true }]],
    ["J32", [{}]],
  ]);
  assert.deepEqual(
    islandView(1, 1, marked, 0).codes,
    new Set(["き01", "A01", "a01"]),
  );
  assert.deepEqual(islandView(2, 1, marked, 0).codes, new Set(["A01", "a01"]));
  assert.deepEqual(islandView(1, 2, marked), { codes: new Set(), boxes: [] });
  const companies = islandView(1, 4, marked);
  assert.equal(companies.codes.size, 127);
  assert.equal(companies.boxes.length, 0);
});

test("island rectangles cover every hidden desk exactly once on all three days", () => {
  for (const day of [1, 2, 3]) {
    const marked =
      day === 1
        ? new Map()
        : new Map([
            ["D12", [{}]],
            ["J31", [{}]],
            ["a09", [{}]],
          ]);
    const { codes, boxes } = islandView(day, 1, marked, 1);
    assert.ok(boxes.length < 600);
    const covered = new Set(codes);
    for (const box of boxes) {
      const inside = visibleTables(1, box, day).filter((p) =>
        contains(box, p.x, p.y),
      );
      assert.ok(inside.length);
      for (const p of inside) {
        assert.ok(!covered.has(p.code), p.code);
        covered.add(p.code);
      }
    }
    for (const p of desks.values())
      assert.equal(
        covered.has(p.code),
        p.floor === 1 && available(p.cell, day),
        p.code,
      );
  }
});
