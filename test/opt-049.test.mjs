import assert from "node:assert/strict";
import test from "node:test";
import { judgeMenus } from "../src/menuJudge.js";

const current = "C110 お品書き";
async function select(text) {
  const candidates = [current, text].map((text) => ({
    text,
    confident: false,
    reason: "review",
  }));
  const [row] = await judgeMenus(
    [{ id: "a", candidates }],
    [{ id: "a", name: "花" }],
    "C110",
    {},
    undefined,
    async (_, body) => {
      const posts = JSON.parse(body.messages[1].content).candidates;
      return { text: JSON.stringify([posts.find((p) => p.text === text).index]) };
    },
  );
  return row.candidates;
}

test("a judge selection without current edition evidence stays behind current menus", async () => {
  for (const text of ["お品書き", "C109 お品書き"]) {
    const posts = await select(text);
    assert.deepEqual(posts.map((p) => p.text), [current, text]);
    assert.ok(posts.every((p) => !p.confident && p.reason === "review"));
  }
});

test("current edition evidence permits reordering while keeping manual review", async () => {
  const text = "Ｃ１１０ 新刊一覧";
  const posts = await select(text);
  assert.deepEqual(posts.map((p) => p.text), [text, current]);
  assert.ok(posts.every((p) => !p.confident && p.reason === "review"));
});
