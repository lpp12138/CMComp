import { test } from "node:test";
import assert from "node:assert/strict";
import { discoveryLimits } from "../src/chatDiscovery.js";

test("047 explicit circle quantities take precedence over subject quantities", () => {
  for (const q of [
    "找两个角色都画的三家社团",
    "找兩個角色都畫的３個社團",
    "找三家社团，都画两个角色",
    "找八个游戏都有涉及的三家社团",
    "Find two characters represented by three circles",
    "캐릭터 두 개 그리는 서클 세 곳",
  ]) assert.deepEqual(discoveryLimits(q), { day: undefined, limit: 3 }, q);
});

test("047 ambiguous counts and subject-only quantities do not cap results", () => {
  for (const q of [
    "找两个角色都画的社团",
    "找两个角色都画的至少三家社团",
    "找两到三家社团",
    "不要推荐三家社团",
    "Find two characters",
    "give me two or three circles",
    "at least 8 circles",
  ]) assert.deepEqual(discoveryLimits(q), { day: undefined, limit: 6 }, q);
});

test("047 retain the requested quantity only when it exceeds six", () => {
  for (const [q, requested] of [
    ["推荐８个", 8],
    ["找两个角色都画的八家社团", 8],
    ["推荐十二家社团", 12],
    ["１２サークル", 12],
    ["show me eight circles", 8],
    ["서클 여덟 곳", 8],
  ]) assert.deepEqual(discoveryLimits(q), { day: undefined, limit: 6, requested }, q);
  assert.deepEqual(discoveryLimits("推荐六家"), { day: undefined, limit: 6 });
});
