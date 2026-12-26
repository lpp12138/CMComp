import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCirclePreferences, saveCirclePreferences } from "../src/circlePreferences.js";

const key = "cmcomp.preference";
function installStorage(t, descriptor) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, ...descriptor });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
}

test("a full store leaves the previous preferences intact and subsequent edits retry saving", (t) => {
  const initial = { learn: true, include: "A" };
  const edited = { learn: false, include: "B", colors: [2, 3] };
  let full = true;
  const storage = new Proxy({ [key]: JSON.stringify(initial) }, {
    set(target, name, value) {
      if (full) throw new DOMException("Full", "QuotaExceededError");
      return Reflect.set(target, name, value);
    },
  });
  installStorage(t, { value: storage });
  assert.deepEqual(loadCirclePreferences(), initial);
  assert.equal(saveCirclePreferences(edited), false);
  assert.deepEqual(loadCirclePreferences(), initial);
  full = false;
  assert.equal(saveCirclePreferences(edited), true);
  assert.deepEqual(loadCirclePreferences(), edited);
  assert.deepEqual(JSON.parse(storage[key]), edited);
});

test("access denied on storage lookup does not interrupt preference changes", (t) => {
  installStorage(t, { get() { throw new DOMException("Blocked", "SecurityError"); } });
  assert.deepEqual(loadCirclePreferences(), { learn: true });
  assert.equal(saveCirclePreferences({ learn: false }), false);
});
