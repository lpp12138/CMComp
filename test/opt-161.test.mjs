import test from "node:test";
import assert from "node:assert/strict";
import { discoverModelTransport, modelProxy } from "../src/runtime.js";
import { agentRequest } from "../src/agent.js";
import { crossSocial } from "../src/crossSocial.js";

test("pending discovery shares one probe and delays only transport-dependent requests", async (t) => {
  const probe = Promise.withResolvers();
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path) => {
    calls.push(path);
    if (path === "/api/agent/info") return probe.promise;
    return Response.json({ ok: true });
  });
  const ready = discoverModelTransport();
  assert.equal(ready, discoverModelTransport());
  const abort = new AbortController();
  const chat = agentRequest("chat", {}, abort.signal);
  const social = crossSocial({
    links: ["https://www.pixiv.net/users/12345"],
    current: [],
    request: () => assert.fail("no companion"),
  });
  await agentRequest("offline-test");
  assert.deepEqual(calls, ["/api/agent/info", "/api/agent/offline-test"]);
  abort.abort();
  probe.resolve(Response.json({ modelTools: false }));
  await ready;
  assert.equal(modelProxy, false);
  await assert.rejects(chat, { name: "AbortError" });
  assert.deepEqual(await social, []);
  assert.equal(calls.length, 2);
});
