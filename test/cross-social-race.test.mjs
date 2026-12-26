import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { fetchBoothSocial } from "../src/circleSync.js";
import { personalApi } from "../src/personal.js";

const pixiv = "https://www.pixiv.net/users/123";
const extra = ["https://x.com/Example", "https://skeb.jp/@Example"];

async function start(webId, options = {}) {
  const row = { webId, day: 1, hall: "东1", space: "ケ54a", name: "Example" };
  const booth = await personalApi("booths", "POST", { ...row, ...options });
  const pending = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const ctrl = new AbortController();
  const read = () =>
    personalApi("team").then(({ booths }) =>
      booths.find((b) => b.id === booth.id),
    );
  const request = async () => ({
    status: "ready",
    rows: [{ ...row, socialUrls: [pixiv] }],
  });
  const direct = [];
  const task = fetchBoothSocial({
    booth,
    request,
    signal: ctrl.signal,
    onDirect: async () => direct.push(await read()),
    enrich({ current }) {
      entered.resolve(current);
      return pending.promise;
    },
  });
  const snapshot = await Promise.race([entered.promise, task]);
  assert.deepEqual(snapshot, [pixiv]);
  const saved = await read();
  assert.deepEqual(direct, options.socialUrl ? [] : [saved]);
  return {
    read,
    saved,
    request,
    ctrl,
    path: "booths/" + booth.id,
    finish() {
      pending.resolve(extra);
      return task;
    },
  };
}

test("a delayed cross-platform result cannot overwrite a manual link or restore a deleted booth", async () => {
  for (const [i, method] of ["PATCH", "DELETE"].entries()) {
    const flow = await start(String(921 + i));
    await personalApi(flow.path, method, { socialUrl: "https://x.com/Edited" });
    const edited = await flow.read();
    assert.equal(
      edited?.socialUrl,
      method === "PATCH" ? "https://x.com/Edited" : undefined,
    );
    assert.equal(await flow.finish(), false);
    assert.deepEqual(await flow.read(), edited);
  }
});

test("the cached direct-link path also checks the snapshot before committing extra links", async () => {
  const flow = await start("923", { socialUrl: pixiv });
  await personalApi(flow.path, "PATCH", { socialUrl: "https://x.com/Edited" });
  const edited = await flow.read();
  assert.equal(await flow.finish(), false);
  assert.deepEqual(await flow.read(), edited);
});

test("a concurrent private note edit survives a successful second write", async () => {
  const flow = await start("924", { marked: true, color: 4 });
  await personalApi(flow.path, "PATCH", { note: "keep" });
  assert.equal(await flow.finish(), true);
  assert.deepEqual(await flow.read(), {
    ...flow.saved,
    note: "keep",
    socialUrls: [pixiv, ...extra],
  });
});

test("closing during enrichment keeps the direct links and allows an immediate retry", async () => {
  const flow = await start("925");
  flow.ctrl.abort();
  await assert.rejects(flow.finish(), { name: "AbortError" });
  assert.deepEqual(await flow.read(), flow.saved);
  assert.equal(
    await fetchBoothSocial({
      booth: flow.saved,
      request: flow.request,
      enrich: async () => extra,
    }),
    true,
  );
  assert.deepEqual((await flow.read()).socialUrls, [pixiv, ...extra]);
});
