import test from "node:test";
import assert from "node:assert/strict";
import { nativeRequest } from "../agent/modelFetch.js";

const url = new URL("https://ollama.com/v1/chat/completions");
const init = {
  method: "POST",
  headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
  body: JSON.stringify({ model: "fixture", messages: [] }),
};

test("native model transport identifies the app and preserves JSON and status", async () => {
  const data = { choices: [{ message: { content: "OK" } }] };
  for (const payload of [data, JSON.stringify(data)]) {
    const result = await nativeRequest(
      {
        async request(options) {
          assert.equal(options.url, url.href);
          assert.equal(options.headers["User-Agent"], "CMComp/1.0");
          assert.equal(
            options.headers.Authorization,
            init.headers.Authorization,
          );
          assert.equal(options.data, init.body);
          assert.equal(options.method, "POST");
          assert.equal(options.disableRedirects, true);
          return { status: 200, data: payload };
        },
      },
      url,
      init,
    );
    assert.deepEqual(await result.json(), data);
  }
  const response = await nativeRequest(
    {
      request: async () => ({ status: 401, data: "Unauthorized" }),
    },
    url,
    init,
  );
  assert.equal(response.status, 401);
  assert.equal(response.ok, false);
});

test("native requests never replay a credentialed request after a redirect", async () => {
  let calls = 0;
  await assert.rejects(
    nativeRequest(
      {
        request: async () => {
          calls++;
          return {
            status: 307,
            headers: { Location: "https://other.example" },
          };
        },
      },
      url,
      init,
    ),
    /redirect/,
  );
  assert.equal(calls, 1);
});

test("abort discards a late native response and prevents new requests", async () => {
  const controller = new AbortController();
  const pending = Promise.withResolvers();
  let calls = 0;
  const request = () =>
    nativeRequest(
      {
        request: () => {
          calls++;
          return pending.promise;
        },
      },
      url,
      { ...init, signal: controller.signal },
    );
  const result = request();
  controller.abort();
  await assert.rejects(result, { name: "AbortError" });
  pending.resolve({ status: 200, data: {} });
  await assert.rejects(request(), { name: "AbortError" });
  assert.equal(calls, 1);
});
