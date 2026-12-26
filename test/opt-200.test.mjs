import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import config from "../vite.config.js";

test("published retirement worker performs no startup or per-request cache work", async () => {
  const assets = [];
  const plugin = config({ mode: "production" }).plugins.find(
    (entry) => entry.name === "public-app-assets",
  );
  plugin.generateBundle.call({ emitFile: (asset) => assets.push(asset) });
  const workers = assets.filter((asset) => asset.fileName === "sw.js");
  assert.equal(workers.length, 1);
  const script = workers[0].source.toString();
  assert.equal(script, readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"));

  const listeners = new Map();
  const calls = [];
  const self = {
    addEventListener: (name, handler) => listeners.set(name, handler),
    skipWaiting: async () => calls.push("skipWaiting"),
    registration: {
      scope: "https://example.org/CMC/",
      unregister: async () => calls.push("unregister"),
    },
  };
  const caches = {
    async keys() {
      calls.push("keys");
      return ["cmcomp-shell-/CMC/:old", "cmcomp-images-v1:/CMC/"];
    },
    async delete(key) {
      calls.push(key);
      return true;
    },
  };
  runInNewContext(script, { self, caches, URL });
  assert.deepEqual(calls, []);
  assert.deepEqual([...listeners.keys()].sort(), ["activate", "install"]);
  for (const event of ["install", "activate"]) {
    const work = [];
    listeners.get(event)({ waitUntil: (task) => work.push(task) });
    assert.ok(work.length);
    await Promise.all(work);
    if (event === "install") assert.deepEqual(calls, ["skipWaiting"]);
  }
  assert.equal(self.onfetch, undefined);
  assert.equal(listeners.has("fetch"), false);
  assert.deepEqual(calls, ["skipWaiting", "keys", "cmcomp-shell-/CMC/:old", "unregister"]);
});
