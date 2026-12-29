import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { favoriteGaps, recoverFavorites } from "../src/useFavoriteCuts.js";
import { withDeferredCuts } from "../src/boothFields.js";

const row = (id, patch) => ({
  id, name: "Test", day: 1, marked: true, space: "ケ55a",
  sourceId: "C109:" + id, ...patch,
});

test("favorite recovery uses durable gaps, selected day and partial purchases without opening cached URLs", () => {
  const stored = { blob: new Blob(["cached"]) };
  const booths = [
    row("later", { day: 2, space: "A01a" }),
    row("done"), row("no", { marked: false }),
    row("partial", { space: "ケ54ab", thumbnailUrl: "first" }),
    row("company", { corporate: true }),
    withDeferredCuts(row("cached"), [stored]),
  ];
  const items = [
    { boothId: "partial", purchased: 1, quantity: 2 },
    { boothId: "done", purchased: 1, quantity: 1 },
  ];
  const ids = () => favoriteGaps({ booths, items }, 1).map(g => g.row.id);
  assert.deepEqual(ids(), ["partial", "done", "later"]);
  assert.ok(stored.blob);
  booths[3].secondThumbnailUrl = "second";
  assert.deepEqual(ids(), ["done", "later"]);
});

test("idle recovery pauses on login, resumes after authentication and stops when hidden", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 100000 });
  globalThis.document = new EventTarget();
  const booths = [row("one"), row("two", { day: 2, space: "A01a" })];
  const calls = [];
  const worker = recoverFavorites(
    () => ({ gaps: favoriteGaps({ booths }, 1) }),
    async (rows, { signal }) => {
      calls.push({ rows, signal });
      if (calls.length === 1) return { status: "login" };
      if (calls.length === 2) {
        rows[0].thumbnailUrl = "restored";
        return { status: "ready" };
      }
      return new Promise(resolve => signal.addEventListener("abort", resolve));
    },
  );
  t.after(() => { worker.dispose(); delete globalThis.document; });
  const tick = async ms => { t.mock.timers.tick(ms); await setImmediate(); };
  await tick(2999);
  assert.equal(calls.length, 0);
  await tick(1);
  await tick(30000);
  assert.equal(calls.length, 1);
  document.dispatchEvent(new Event("cmcomp-catalog-resumed"));
  await tick(3000);
  await tick(3000);
  assert.deepEqual(calls.map(c => c.rows.map(r => r.id)), [["one"], ["one"], ["two"]]);
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  assert.ok(calls[2].signal.aborted);
  await tick(30000);
  assert.equal(calls.length, 3);
});

test("newly visible cards share a pending favorite read and unrelated work yields", async () => {
  const { fetchVisibleCuts } = await import("../src/useVisibleCuts.js");
  const first = row("first"), second = row("second"), third = row("third");
  const controller = new AbortController();
  const gate = Promise.withResolvers();
  const inFlight = fetchVisibleCuts([first], { signal: controller.signal, background: controller }, () => gate.promise);
  const visible = fetchVisibleCuts([first], {}, () => assert.fail("duplicate read"));
  gate.resolve({ status: "ready", missing: 0 });
  await Promise.all([inFlight, visible]);
  assert.equal(controller.signal.aborted, false);
  const old = fetchVisibleCuts([second], { signal: controller.signal, background: controller },
    ({ signal }) => new Promise(resolve => signal.addEventListener("abort", () => resolve({ status: "idle" }))));
  await fetchVisibleCuts([third], {}, async () => ({ status: "ready" }));
  assert.equal(controller.signal.aborted, true);
  await old;
});
