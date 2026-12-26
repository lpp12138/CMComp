import assert from "node:assert/strict";
import test from "node:test";
import { canKeepChat } from "../src/chatMemory.js";

const memory = { enabled: true, resume: false, notes: ["one"], history: [] };
test("additional notes preserve the active chat without enabling persistence", () => {
  const added = { ...memory, notes: ["two", "one"] };
  assert.equal(canKeepChat(memory, added), true);
  assert.equal(canKeepChat(memory, { ...added, notes: ["three", ...added.notes] }), true);
  assert.equal(canKeepChat(added, memory), false);
});
test("privacy changes and new transcripts invalidate the active chat", () => {
  for (const patch of [
    { enabled: false },
    { resume: true },
    { notes: ["replacement"] },
    { notes: [] },
    { unavailable: true },
  ]) {
    assert.equal(canKeepChat(memory, { ...memory, ...patch }), false);
  }
  const saved = {
    ...memory,
    resume: true,
    history: [{ role: "user", content: "message" }],
  };
  assert.equal(canKeepChat(saved, { ...saved, history: [] }), false);
  assert.equal(canKeepChat(saved, { ...saved, notes: ["two", "one"] }), true);
});
