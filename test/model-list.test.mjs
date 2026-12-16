import assert from "node:assert/strict";
import test from "node:test";
import { listModels } from "../agent/modelList.js";

const base = "https://relay.example/subscription/v1/chat/completions/?group=2";

test("query and relay prefix survive, model names trimmed and deduplicated", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      data: [
        { id: " first ", name: "One " },
        "first ",
        " second ",
        { name: "third" },
        null,
        {},
        42,
        " ",
      ],
    }),
  );
  assert.deepEqual(await listModels({ base, key: " example " }), {
    models: [
      { id: "first", name: "One" },
      { id: "second", name: "second" },
      { id: "third", name: "third" },
    ],
  });
  const [url, opts] = mock.mock.calls[0].arguments;
  assert.equal(
    url.href,
    "https://relay.example/subscription/v1/models?group=2",
  );
  assert.equal(opts.method, "GET");
  assert.equal(opts.headers.Authorization, "Bearer example");
});

test("local list without credentials, raw arrays and existing models path", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json(["local"]),
  );
  for (const path of ["v1", "v1/models/"]) {
    assert.deepEqual(
      await listModels({ base: "http://localhost:8080/" + path }),
      { models: [{ id: "local", name: "local" }] },
    );
    const [url, opts] = mock.mock.calls.at(-1).arguments;
    assert.equal(url.pathname, "/v1/models");
    assert.equal(opts.headers.Authorization, undefined);
  }
});

test("native Gemini, native Claude and compatible Gemini authentication", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async (url) =>
    Response.json(
      url.hostname === "api.anthropic.com"
        ? { data: [{ id: "claude", display_name: "Claude" }] }
        : { models: [{ name: "models/gemini", displayName: "Gemini" }] },
    ),
  );
  for (const [domain, path, header, value, id, name] of [
    [
      "api.anthropic.com",
      "/v1/models",
      "x-api-key",
      "example",
      "claude",
      "Claude",
    ],
    [
      "generativelanguage.googleapis.com",
      "/v1beta/models",
      "x-goog-api-key",
      "example",
      "gemini",
      "Gemini",
    ],
    [
      "generativelanguage.googleapis.com/v1beta/openai",
      "/v1beta/openai/models",
      "Authorization",
      "Bearer example",
      "models/gemini",
      "Gemini",
    ],
  ]) {
    assert.deepEqual(
      await listModels({ base: "https://" + domain, key: "example" }),
      { models: [{ id, name }] },
    );
    const [url, opts] = mock.mock.calls.at(-1).arguments;
    assert.equal(url.pathname, path);
    assert.equal(opts.headers[header], value);
    if (header !== "Authorization")
      assert.equal(opts.headers.Authorization, undefined);
  }
});

test("model list errors omit response, request URL and credentials", async (t) => {
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("secret", { status: 429 }),
  );
  await assert.rejects(listModels({ base, key: "secret" }), {
    message: "模型列表 HTTP 429",
  });
  mock.mock.mockImplementation(async () => new Response("secret"));
  await assert.rejects(listModels({ base }), {
    message: "模型列表格式不受支持",
  });
  mock.mock.mockImplementation(async () => {
    throw Error("secret");
  });
  await assert.rejects(listModels({ base }), {
    message: "无法连接模型列表接口",
  });
});

test("caller abort and 15s deadline cancel listing", async (t) => {
  const timeout = new AbortController();
  const deadline = t.mock.method(AbortSignal, "timeout", () => timeout.signal);
  const mock = t.mock.method(globalThis, "fetch", async (_url, { signal }) => {
    timeout.abort(new DOMException("Timed out", "TimeoutError"));
    signal.throwIfAborted();
  });
  await assert.rejects(listModels({ base }, AbortSignal.abort()), {
    name: "AbortError",
  });
  assert.equal(mock.mock.callCount(), 0);
  await assert.rejects(listModels({ base }, new AbortController().signal), {
    name: "TimeoutError",
  });
  assert.equal(deadline.mock.calls.at(-1).arguments[0], 15000);
});

test("native list follows page tokens, skips embeddings and stops repeated cursors", async (t) => {
  const stub = t.mock.method(globalThis, "fetch", async (url) =>
    Response.json({
      models: [
        {
          name: url.searchParams.has("pageToken")
            ? "models/next"
            : "models/first",
        },
        { name: "models/embed", supportedGenerationMethods: ["embedContent"] },
      ],
      nextPageToken: "page-2",
    }),
  );
  assert.deepEqual(
    (
      await listModels({
        base: "https://generativelanguage.googleapis.com/v1beta",
      })
    ).models.map((m) => m.id),
    ["first", "next"],
  );
  assert.equal(stub.mock.callCount(), 2);
});
