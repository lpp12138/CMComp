import test from "node:test";
import assert from "node:assert/strict";
import { dispatchMcp } from "../src/mcpDispatch.js";

const options = { searchMode: "exa" };
const workspace = {
  t: { event: "C109", booths: [] },
  modelSettings: () => options,
};
function search(ctx, signal, query = "C109 星図") {
  return dispatchMcp("web_search", { query }, ctx, signal);
}
function fakeService(t) {
  const calls = [];
  t.mock.method(globalThis, "fetch", (url, { body, signal }) => {
    assert.equal(url, "/api/agent/websearch");
    const response = Promise.withResolvers();
    const { query } = JSON.parse(body);
    calls.push({
      query,
      signal,
      finish: () =>
        response.resolve(
          Response.json({ query, results: [{ url: "https://example.org" }] }),
        ),
      fail: () => response.reject(Error("offline")),
    });
    signal.addEventListener("abort", () => response.reject(signal.reason), {
      once: true,
    });
    return response.promise;
  });
  return calls;
}

test("concurrent identical web queries share one live lookup, not credentials or completed results", async (t) => {
  const calls = fakeService(t);
  const shared = Array.from({ length: 24 }, () => search(workspace));
  const separate = [
    search({ ...workspace, t: { ...workspace.t } }),
    search({ ...workspace, modelSettings: () => ({ ...options }) }),
    search(workspace, undefined, "C109 星雲"),
  ];
  const discovery = dispatchMcp(
    "discover_circles",
    { query: "星図" },
    workspace,
  );
  assert.equal(calls.length, 4);
  calls.forEach((call) => call.finish());
  assert.equal((await discovery).web.status, "leads");
  assert.equal((await Promise.all([...shared, ...separate])).length, 27);
  const next = search(workspace);
  assert.equal(calls.length, 5);
  calls.at(-1).finish();
  await next;
});

test("aborting one caller leaves others running, last cancellation releases the slot", async (t) => {
  const calls = fakeService(t);
  const a = new AbortController(),
    b = new AbortController();
  const first = search(workspace, a.signal),
    second = search(workspace, b.signal);
  a.abort();
  await assert.rejects(first, { name: "AbortError" });
  assert.equal(calls[0].signal.aborted, false);
  b.abort();
  await assert.rejects(second, { name: "AbortError" });
  assert.equal(calls[0].signal.aborted, true);
  const retry = search(workspace);
  calls.at(-1).fail();
  await assert.rejects(retry, /offline/);
  const last = search(workspace);
  assert.equal(calls.length, 3);
  calls.at(-1).finish();
  await last;
});

test("same-tick retry after cancellation starts a fresh lookup", async (t) => {
  const calls = fakeService(t);
  const a = new AbortController();
  const first = search(workspace, a.signal);
  a.abort();
  const retry = search(workspace);
  calls.at(-1).finish();
  await assert.rejects(first, { name: "AbortError" });
  await retry;
  assert.equal(calls.length, 2);
  assert.equal(calls[0].signal.aborted, true);
});
