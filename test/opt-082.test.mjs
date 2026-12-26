import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const worker = readFileSync(
  new URL("../public/sw.js", import.meta.url),
  "utf8",
);

async function activate(caches, events) {
  const handlers = {};
  const self = {
    registration: {
      scope: "https://example.org/CMComp/",
      async unregister() {
        events.push("unregister");
      },
    },
    addEventListener(name, handler) {
      handlers[name] = handler;
    },
  };
  runInNewContext(worker, { self, URL, caches });
  let pending;
  handlers.activate({ waitUntil: (promise) => (pending = promise) });
  assert.ok(pending);
  await pending;
}

test("worker retires after attempting every local shell despite deletion failures", async () => {
  const events = [];
  const first = "cmcomp-shell-/CMComp/:a";
  const second = "cmcomp-shell-/CMComp/:b";
  const transient = "cmcomp-shell-/CMComp/:c";
  const keep = [
    "cmcomp-shell-0123456789ab",
    "cmcomp-shell-/:d",
    "cmcomp-images-v1:/CMComp/",
  ];
  const remaining = new Set([first, second, transient, ...keep]);
  let failed = false;
  await activate(
    {
      async keys() {
        return [...remaining];
      },
      async delete(key) {
        await new Promise((resolve) => setImmediate(resolve));
        events.push(key);
        if (key === first) throw new Error("persistent failure");
        if (key === transient && !failed) {
          failed = true;
          throw new Error("temporary failure");
        }
        return remaining.delete(key);
      },
    },
    events,
  );
  assert.deepEqual([...remaining], [first, ...keep]);
  assert.equal(events.pop(), "unregister");
  assert.deepEqual(
    events.sort(),
    [first, first, second, transient, transient].sort(),
  );
});

test("worker still retires when CacheStorage is inaccessible", async () => {
  const events = [];
  await activate(
    {
      async keys() {
        throw new Error("storage unavailable");
      },
    },
    events,
  );
  assert.deepEqual(events, ["unregister"]);
});
