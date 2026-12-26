import test from "node:test";
import assert from "node:assert/strict";
import { complete } from "../agent/model.js";

const settings = {
  base: "https://fixture.invalid/v1",
  model: "gpt-5.4",
  reasoningEffort: "high",
  messages: [],
};
function interrupted(status = 200) {
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"choices":['));
        controller.error(new TypeError("private upstream details"));
      },
    }),
    { status },
  );
}

test("a failed HTTP 200 body read offers retry without replaying the POST", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => interrupted());
  await assert.rejects(complete(settings), (err) => {
    assert.match(err.message, /中断.*重试/);
    assert.doesNotMatch(err.message, /工具调用|private/);
    return true;
  });
  assert.equal(request.mock.callCount(), 1);
});

test("invalid JSON is diagnosed separately from transport and tool support", async (t) => {
  const bodies = ["<html>private</html>", '{"choices":[', ""];
  const request = t.mock.method(globalThis, "fetch", async () =>
    new Response(bodies.shift()),
  );
  while (bodies.length)
    await assert.rejects(complete(settings), (err) => {
      assert.match(err.message, /JSON/);
      assert.doesNotMatch(err.message, /工具调用|中断|private/);
      return true;
    });
  assert.equal(request.mock.callCount(), 3);
});

test("unreadable optional error details preserve HTTP status", async (t) => {
  const replies = [interrupted(400), new Response("<html>", { status: 422 })];
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  await assert.rejects(complete(settings), /HTTP 400/);
  await assert.rejects(complete(settings), /HTTP 422/);
});
