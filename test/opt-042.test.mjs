import assert from "node:assert/strict";
import test from "node:test";
import { releaseSupported } from "../src/chatDiscovery.js";

const a = {
  title: "甲 C109",
  snippet: "新刊あります",
  url: "https://example.com/a",
};
const b = { title: "乙 C109", snippet: "作業中", url: "https://example.com/b" };
const line = "1. **甲** 【新刊あります】";
const supported = (answer, evidence) =>
  releaseSupported(answer, evidence, "C109");

test("042 rejects borrowed quotes and links across search hits", () => {
  assert.ok(supported(line + " " + a.url, [a, b]));
  assert.ok(!supported(line + " " + b.url, [a, b]));
  assert.ok(!supported(line.replace("甲", "乙"), [a, b]));
  assert.ok(!supported(line + "\n2. **乙** 【新刊あります】", [a, b]));
  assert.ok(
    !supported(line, [{ ...a, title: "甲 C109 新刊", snippet: "あります" }]),
  );
  assert.ok(!supported(line, "甲 C109 新刊あります"));
});

test("042 checks unquoted context and edition", () => {
  for (const snippet of [
    "新刊ありますかも",
    "新刊あります。延期",
    "新刊あります？",
  ])
    assert.ok(!supported(line, [{ ...a, snippet }]));
  for (const title of ["甲 C108", "甲 C109 C108", "甲"])
    assert.ok(!supported(line, [{ ...a, title }]));
});

test("042 binds profile quotes to a unique catalog ID", () => {
  const row = { id: "a", name: "甲", description: "新刊あります" };
  const proofs = new Map();
  assert.ok(releaseSupported(line, [row], "C109", proofs));
  assert.equal(proofs.get("甲").id, "a");
  assert.ok(!supported(line, [{ ...row, name: "乙" }]));
  assert.ok(!supported(line, [row, { ...row, id: "b" }]));
  assert.ok(
    !supported(line.replace("甲", "乙"), [
      row,
      { id: "b", name: "乙", description: "作業中" },
    ]),
  );
});
