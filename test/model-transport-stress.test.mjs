import test from "node:test";
import assert from "node:assert/strict";
import { complete } from "../agent/model.js";

const settings = {
  base: "http://127.0.0.1:9999/v1",
  model: "fixture",
  messages: [{ role: "user", content: "收藏这家社团" }],
  tools: [{ type: "function", function: { name: "set_mark" } }],
};
const call = {
  id: "first",
  type: "function",
  function: { name: "set_mark", arguments: '{"id":"a","marked":true}' },
};
const message = { role: "assistant", content: null, tool_calls: [call] };
const reply = (message, finish_reason) =>
  Response.json({ choices: [{ finish_reason, message }] });

test("truncated tool calls and partial prose never reach the caller even when their JSON is valid", async (t) => {
  for (const reason of ["length", "max_tokens", "content_filter", "error"]) {
    for (const payload of [message, { content: "已完成" }]) {
      const fetch = t.mock.method(globalThis, "fetch", async () =>
        reply(payload, reason),
      );
      await assert.rejects(complete(settings), /不完整|未能完成/);
      assert.equal(fetch.mock.callCount(), 1);
      fetch.mock.restore();
    }
  }
});

test("a single malformed tool call invalidates the entire model turn before any action", async (t) => {
  const invalid = [
    "set_mark",
    { length: 1 },
    [null],
    [call, call],
    [call, { ...call, id: " " }],
    [{ ...call, type: "other" }],
    [{ id: "one", function: {} }],
    [{ ...call, function: { ...call.function, name: "" } }],
    ...['{"id":', "null", "[]", 7, { id: "a" }].map((args) => [
      call,
      { ...call, id: "other", function: { ...call.function, arguments: args } },
    ]),
    [],
  ];
  let index = 0;
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    reply({ content: "已完成", tool_calls: invalid[index++] }, "tool_calls"),
  );
  for (const row of invalid)
    await assert.rejects(
      complete(settings),
      /无效的工具调用/,
      JSON.stringify(row),
    );
  assert.equal(fetch.mock.callCount(), invalid.length);
});

test("empty, reasoning-only, malformed or failed envelopes cannot masquerade as valid completions", async (t) => {
  const fixtures = [
    () => new Response("<html>failed</html>"),
    () => Response.json({ choices: [] }),
    () => reply({ reasoning_content: "internal", content: " " }),
    () => reply({ role: "user", content: "已收藏" }),
    () =>
      Response.json({ error: { message: "internal" }, choices: [{ message }] }),
    () =>
      Response.json({ choices: [{ message, error: { message: "internal" } }] }),
  ];
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    fixtures.shift()(),
  );
  const count = fixtures.length;
  while (fixtures.length)
    await assert.rejects(complete(settings), /未收到有效回复|未能完成/);
  assert.equal(fetch.mock.callCount(), count);
});

test("valid tool calls survive transport and only the original DeepSeek endpoint receives its reasoning back", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    reply({ ...message, reasoning_content: "internal" }, "tool_calls"),
  );
  const relay = await complete(settings);
  assert.deepEqual(relay.message, message);
  const native = await complete({
    ...settings,
    base: "https://api.deepseek.com",
  });
  assert.deepEqual(native.message, {
    ...message,
    reasoning_content: "internal",
  });
});

test("HTTP status errors preserve actionable context, hide upstream bodies, and never auto-retry", async (t) => {
  for (const status of [401, 403, 404, 429, 500, 503]) {
    const fetch = t.mock.method(globalThis, "fetch", async () =>
      Response.json({ error: { message: "sensitive" } }, { status }),
    );
    await assert.rejects(
      complete(settings),
      (e) =>
        e.message.includes("HTTP " + status) &&
        !e.message.includes("sensitive"),
    );
    assert.equal(fetch.mock.callCount(), 1);
    fetch.mock.restore();
  }
});

test("timeouts and user cancellation during response bodies beat status and partial results", async (t) => {
  const options = { ...settings, model: "gpt-5.4", reasoningEffort: "high" };
  let timeout, caller, status, stop, throwBody;
  t.mock.method(
    AbortSignal,
    "timeout",
    () => (timeout = new AbortController()).signal,
  );
  t.mock.method(globalThis, "fetch", async () => ({
    status,
    ok: status === 200,
    async json() {
      if (stop === "timeout")
        timeout.abort(new DOMException("", "TimeoutError"));
      else caller.abort();
      if (throwBody) throw new DOMException("", "AbortError");
      return { choices: [{ message }] };
    },
  }));
  for (status of [200, 422]) {
    for (throwBody of [true, false]) {
      for (stop of ["timeout", "caller"]) {
        caller = new AbortController();
        await assert.rejects(
          complete(options, caller.signal),
          stop === "timeout" ? /超时/ : /已取消/,
        );
      }
    }
  }
});

test("transport detects an already aborted request and a fetch that rejects with a generic abort on timeout", async (t) => {
  const timeout = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => timeout.signal);
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    timeout.abort(new DOMException("", "TimeoutError"));
    throw new DOMException("", "AbortError");
  });
  await assert.rejects(complete(settings, AbortSignal.abort()), /已取消/);
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(complete(settings), /超时/);
  assert.equal(fetch.mock.callCount(), 1);
});

test("an interrupted write proposal never opens confirmation or mutates the chat workspace", async (t) => {
  const { runAgentTurn } = await import("../src/agentChat.js");
  const api = t.mock.fn();
  const approve = t.mock.fn(() => true);
  const workspace = {
    isLocal: true,
    viewGit: false,
    api,
    load: async () => {},
    t: {
      id: "personal",
      event: "C109",
      booths: [{ id: "a", name: "测试", day: 1, space: "A01a" }],
      items: [],
    },
  };
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    reply(message, "length"),
  );
  await assert.rejects(
    runAgentTurn({
      question: "给测试社团添加星标",
      signal: new AbortController().signal,
      getContext: () => workspace,
      approve,
      complete: async (request, signal) =>
        (await complete({ ...settings, ...request }, signal)).message,
    }),
    /模型回复不完整/,
  );
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(api.mock.callCount(), 0);
  assert.equal(approve.mock.callCount(), 0);
});
