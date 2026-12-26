import test from "node:test";
import assert from "node:assert/strict";
import { browserScan } from "../src/browserScan.js";

test("browser scans defer and throttle full cleanup while honoring live limits and expiry", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const idle = [];
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const oldIdle = Object.getOwnPropertyDescriptor(globalThis, "requestIdleCallback");
  t.after(() => {
    for (const [name, descriptor] of [["localStorage", oldStorage], ["requestIdleCallback", oldIdle]]) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  let sweeps = 0;
  const data = {
    getItem(key) { return this[key] ?? null; },
    setItem(key, value) { this[key] = value; },
    removeItem(key) { delete this[key]; },
  };
  for (let i = 0; i < 1000; i++)
    data["cmcomp.scan.x/old" + i] = JSON.stringify({ until: now });
  data["cmcomp.scan.bad"] = "{";
  data["other"] = "untouched";
  data["cmcomp.scan.x/user"] = JSON.stringify({ until: now + 10, candidates: [] });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: new Proxy(data, {
      ownKeys(target) {
        sweeps++;
        return Reflect.ownKeys(target);
      },
    }),
  });
  globalThis.requestIdleCallback = (callback) => idle.push(callback);
  let reads = 0;
  const scan = async () => (await browserScan({
    event: "C109",
    booths: [{ id: "user", socialUrl: "https://x.com/user" }],
  }, async () => { reads++; return []; }))[0].status;

  for (let i = 0; i < 10; i++) assert.equal(await scan(), "empty");
  assert.equal(sweeps, 0);
  assert.equal(idle.length, 1);
  now += 10;
  data["cmcomp.scan.x"] = JSON.stringify({ until: now + 10 });
  assert.equal(await scan(), "blocked");
  assert.equal(reads, 0);
  now += 10;
  assert.equal(await scan(), "empty");
  assert.equal(reads, 1);
  idle.shift()();
  assert.equal(sweeps, 1);
  assert.equal(data["cmcomp.scan.x/old999"], undefined);
  assert.equal(data["cmcomp.scan.bad"], undefined);
  assert.equal(data.other, "untouched");
  assert.equal(await scan(), "empty");
  assert.equal(reads, 1);
  assert.equal(idle.length, 0);
  now += 6 * 3600_000;
  await scan();
  assert.equal(reads, 2);
  assert.equal(idle.length, 1);
});

test("timer fallback defers cleanup without requestIdleCallback", async (t) => {
  const { browserScan } = await import("../src/browserScan.js?timer");
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const oldIdle = Object.getOwnPropertyDescriptor(globalThis, "requestIdleCallback");
  t.after(() => {
    if (oldStorage) Object.defineProperty(globalThis, "localStorage", oldStorage);
    else delete globalThis.localStorage;
    if (oldIdle) Object.defineProperty(globalThis, "requestIdleCallback", oldIdle);
  });
  delete globalThis.requestIdleCallback;
  const key = "cmcomp.scan.x/stale";
  const data = {
    [key]: JSON.stringify({ until: 1 }),
    getItem(name) { return this[name]; },
    removeItem(name) { delete this[name]; },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: data });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await browserScan({ booths: [], event: "C109" });
  assert.ok(data[key]);
  t.mock.timers.tick(1000);
  assert.equal(data[key], undefined);
});
