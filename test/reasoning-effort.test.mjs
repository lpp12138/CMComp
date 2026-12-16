import assert from "node:assert/strict";
import test from "node:test";
import { complete, reasoningPolicy } from "../agent/model.js";
import { chatCompletion } from "../src/model.js";

const grok = { base: "https://api.x.ai/v1", model: "grok-4.7-latest" };

test("chat effort distinguishes provider defaults, supported levels and unsupported choices", () => {
  for (const [host, model, reasoningEffort, params] of [
    ["api.x.ai", "grok-4.7", "auto", { reasoning_effort: "low" }],
    ["api.x.ai", "grok-4.7", "default", {}],
    ["api.x.ai", "grok-4.3", "none", { reasoning_effort: "none" }],
    [
      "openrouter.ai",
      "x-ai/grok-4.7",
      "medium",
      { reasoning: { effort: "medium" } },
    ],
    ["api.openai.com", "gpt-5.4", "none", { reasoning_effort: "none" }],
    ["api.openai.com", "o3", "high", { reasoning_effort: "high" }],
    [
      "api.deepseek.com",
      "deepseek-v4-pro",
      "low",
      { thinking: { type: "enabled" }, reasoning_effort: "low" },
    ],
    ["api.z.ai", "glm-5", "none", { thinking: { type: "disabled" } }],
    [
      "dashscope-intl.aliyuncs.com",
      "qwen3.5-plus",
      "none",
      { enable_thinking: false },
    ],
    ["relay.example", "grok-4.7", "auto", {}],
  ]) {
    const policy = reasoningPolicy({
      base: "https://" + host,
      model,
      reasoningEffort,
    });
    assert.ok(policy.supported.includes(reasoningEffort));
    assert.deepEqual(policy.params, params);
  }
  for (const [model, reasoningEffort] of [
    ["grok-4.3", "high"],
    ["grok-4.7", "none"],
    ["unknown", "medium"],
  ]) {
    const policy = reasoningPolicy({ ...grok, model, reasoningEffort });
    assert.ok(!policy.supported.includes(reasoningEffort));
    assert.deepEqual(policy.params, {});
    assert.match(policy.label, /不支持/);
  }
});

test("chat completion carries user effort to the gateway while expansion remains independent", async (t) => {
  const bodies = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const body = JSON.parse(init.body);
    if (String(url) === "/api/agent/chat")
      return Response.json(await complete(body));
    bodies.push(body);
    return Response.json({ choices: [{ message: { content: "ok" } }] });
  });
  const options = { ...grok, reasoningEffort: "high", expandEffort: "low" };
  await chatCompletion(options, { messages: [] });
  await complete({ ...options, messages: [] });
  assert.deepEqual(
    bodies.map((b) => b.reasoning_effort),
    ["high", "low"],
  );
});

test("an unsupported gateway response explains the fallback without retrying paid requests", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { param: "reasoning_effort" } }, { status: 400 }),
  );
  await assert.rejects(
    complete({ ...grok, reasoningEffort: "medium", messages: [] }),
    /模型默认/,
  );
  assert.equal(fetch.mock.callCount(), 1);
});
