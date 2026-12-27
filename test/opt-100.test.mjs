import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const main = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
const start = main.indexOf("useEffect(", main.indexOf("const refreshing ="));
const dependencies = "}, [token, root, viewGit, sessionRevision]);";
const end = main.indexOf(dependencies, start);
assert.ok(start >= 0 && end > start);

function mount({ isLocal = false, viewGit = false, token = "session" } = {}) {
  const window = new EventTarget();
  const document = new EventTarget();
  const refreshing = { current: false };
  const timers = new Set();
  const reads = [];
  const scope = {
    window, document, refreshing, isLocal, viewGit, token,
    root: "", sessionRevision: 0, version: { current: 0 },
    useEffect: (setup) => setup(),
    setInterval(fn, delay) {
      assert.equal(delay, 8000);
      timers.add(fn);
      return fn;
    },
    clearInterval: (fn) => timers.delete(fn),
    load: () => new Promise((resolve) => reads.push(resolve)),
  };
  const cleanup = Function(...Object.keys(scope),
    "return " + main.slice(start, end + dependencies.length)
  )(...Object.values(scope));
  return {
    reads, timers, refreshing, document, cleanup,
    reconnect: () => window.dispatchEvent(new Event("online")),
  };
}

test("remote reconnect refreshes immediately and coalesces overlapping reads", async () => {
  const app = mount();
  assert.equal(app.reads.length, 1);
  app.reconnect();
  assert.equal(app.reads.length, 1);
  await app.reads[0]();
  app.document.hidden = true;
  app.reconnect();
  app.document.hidden = false;
  app.refreshing.current = true;
  app.reconnect();
  assert.equal(app.reads.length, 1);
  app.refreshing.current = false;
  app.reconnect();
  assert.equal(app.reads.length, 2);
  const [poll] = app.timers;
  app.reconnect();
  poll();
  assert.equal(app.reads.length, 2);
  await app.reads[1]();
  poll();
  assert.equal(app.reads.length, 3);
  await app.reads[2]();
  app.cleanup();
  app.reconnect();
  assert.equal(app.timers.size, 0);
  assert.equal(app.reads.length, 3);
});

test("local, Git and signed-out views skip remote reconnect", async () => {
  const local = mount({ isLocal: true });
  await local.reads[0]();
  local.reconnect();
  assert.equal(local.reads.length, 1);
  local.document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(local.reads.length, 2);
  local.cleanup();
  for (const options of [{ viewGit: true }, { token: "" }]) {
    const app = mount(options);
    app.reconnect();
    assert.equal(app.timers.size, 0);
    assert.equal(app.reads.length, 0);
  }
});
