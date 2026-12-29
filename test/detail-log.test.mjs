import assert from "node:assert/strict";
import test from "node:test";
import "fake-indexeddb/auto";
import {
  clearDetails,
  detailCsv,
  detailEnabled,
  detailLimit,
  logDetail,
  readDetails,
  setDetailEnabled,
  startDetailLog,
} from "../src/detailLog.js";

test("detailed logs are opt-in, bounded, pseudonymous and never contain user payloads", async (t) => {
  const local = new Map();
  function replace(key, value) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  replace("localStorage", {
    getItem: (k) => local.get(k),
    setItem: (k, v) => local.set(k, v),
    removeItem: (k) => local.delete(k),
  });
  replace("window", new EventTarget());
  replace("document", new EventTarget());
  startDetailLog();
  assert.equal(detailEnabled(), false);
  await logDetail("map.open");
  assert.deepEqual(await readDetails(), []);
  await setDetailEnabled(true);
  const privateValue = "secret-value";
  await logDetail("map.open", {
    name: privateValue,
    ref: privateValue,
    day: 1,
    page: 0,
    mode: "team",
    quantity: 2,
    purchased: 0,
    status: privateValue,
    method: privateValue,
    url: privateValue,
    token: privateValue,
    code: privateValue,
  });
  await logDetail("purchase.toggle", {
    ref: privateValue,
    success: true,
    purchased: 1,
  });
  await logDetail("workspace.error", {
    method: "PATCH",
    resource: "items",
    code: 409,
    success: false,
  });
  await logDetail(privateValue);
  window.dispatchEvent(
    Object.assign(new Event("error"), { message: privateValue }),
  );
  window.dispatchEvent(new Event("offline"));
  document.dispatchEvent(new Event("visibilitychange"));
  const rows = await readDetails();
  assert.deepEqual(
    rows.map((r) => r.event),
    [
      "log.enabled",
      "map.open",
      "purchase.toggle",
      "workspace.error",
      "app.error",
      "app.offline",
      "app.visible",
    ],
  );
  assert.equal(rows[1].ref, 1);
  assert.equal(rows[1].ref, rows[2].ref);
  assert.equal(rows[1].purchased, 0);
  assert.equal(rows[3].code, 409);
  assert.equal(rows[3].success, false);
  assert.doesNotMatch(JSON.stringify(rows), /secret-value/);
  const csv = await (await detailCsv()).text();
  assert.doesNotMatch(csv, /secret-value/);
  assert.match(csv, /purchase.toggle/);
  await setDetailEnabled(false);
  await logDetail("workspace.write");
  assert.deepEqual(await readDetails(), rows);
  await setDetailEnabled(true);
  await Promise.all(
    Array.from({ length: detailLimit + 3 }, (_, count) =>
      logDetail("workspace.load", { count }),
    ),
  );
  const recent = await readDetails();
  assert.equal(recent.length, detailLimit);
  assert.equal(recent[0].count, 3);
  assert.equal(recent.at(-1).count, detailLimit + 2);
  await clearDetails();
  assert.deepEqual(await readDetails(), []);
  assert.equal(detailEnabled(), true);
  await setDetailEnabled(false);
});
