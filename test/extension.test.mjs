import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.mjs";
import { extensionOrigin, createExtension } from "../agent/x-extension.mjs";

test("local extension relays only a requested X profile, then disconnects", async (t) => {
  const cache = mkdtempSync(join(tmpdir(), "cmcomp-ext"));
  const prev = process.env.XDG_CACHE_HOME;
  process.env.XDG_CACHE_HOME = cache;
  await import("../agent/gateway.mjs");
  if (prev === undefined) delete process.env.XDG_CACHE_HOME;
  else process.env.XDG_CACHE_HOME = prev;
  const server = createApp(undefined, { CMCOMP_MODE: "web" });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    rmSync(cache, { force: true, recursive: true });
  });
  async function post(path, data) {
    const r = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/agent/" + path,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(path === "x-extension" ? { origin: extensionOrigin } : {}),
        },
        body: JSON.stringify(data),
      },
    );
    assert.equal(r.status, 200);
    return r.json();
  }
  const ext = (data) => post("x-extension", data);
  const poll = ext({ action: "poll" });
  for (let i = 0; i < 20; i++)
    if ((await post("x", { action: "extension" })).connected) break;
  assert.equal((await post("x", { action: "extension" })).stage, "extension");
  const scan = post("scan", {
    booths: [{ id: "probe", socialUrl: "https://x.com/example" }],
    event: "C109",
  });
  const { id, handle } = await poll;
  assert.equal(handle, "example");
  const postData = {
    menuUrl: "https://x.com/example/status/1",
    images: ["https://pbs.twimg.com/media/test"],
    text: "C109 お品書き",
  };
  await ext({
    action: "result",
    id,
    feed: [postData, { ...postData, menuUrl: "https://x.com/other/status/1" }],
  });
  const [result] = await scan;
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].confident, true);
  await ext({ action: "stop" });
  assert.equal((await post("x", { action: "extension" })).connected, false);
});
test("aborting a scan ignores late extension results", async () => {
  const ext = createExtension(),
    ctrl = new AbortController();
  const r = ext.read("a", ctrl.signal);
  const job = await ext.exchange({ action: "poll" }, ctrl.signal);
  ctrl.abort();
  await assert.rejects(r, { name: "AbortError" });
  const next = ext.read("b");
  await ext.exchange({ action: "result", id: job.id, feed: [] });
  ext.stop();
  await assert.rejects(next, /中断/);
});
