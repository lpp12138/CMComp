import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { mobileCatalog } from "../src/mobileCatalog.js";
import { windowsSession } from "../src/windowsSession.js";
import { macRequest } from "../src/macSession.js";
import { mapRequest } from "../src/catalogRequest.js";

const map = { action: "mapCuts", spaces: ["A01"], day: 1 };
const edit = { action: "favorite", name: "Test", day: 1 };
const value = { webId: "1", marked: true, color: 3 };

for (const platform of ["Capacitor", "Windows", "Mac"]) {
  test(
    platform + " waits for stale map completion before edit and readback",
    async (t) => {
      const calls = [];
      const held = Promise.withResolvers();
      t.after(() => held.resolve({ result: { status: "idle" } }));
      const plugin = {
        async run({ input, requestId, slot }) {
          calls.push([
            input.patch?.inspect ? "inspect" : input.action,
            slot,
            requestId,
          ]);
          if (input.action === "mapCuts") return held.promise;
          return { result: { value, changed: !input.patch.inspect } };
        },
        async cancel({ slot, requestId }) {
          calls.push(["cancel", slot, requestId]);
        },
      };
      const bridge = new EventTarget();
      bridge.postMessage = async (message) => {
        if (message.input.action === "cancel")
          return plugin.cancel({ slot: message.slot, requestId: message.id });
        const { result } = await plugin.run(message);
        bridge.dispatchEvent(
          new MessageEvent("message", { data: { id: message.id, result } }),
        );
      };
      if (platform === "Mac") {
        const previous = globalThis.webkit;
        t.after(() => {
          globalThis.webkit = previous;
        });
        globalThis.webkit = {
          messageHandlers: {
            cmcompSession: {
              async postMessage(message) {
                if (message.cancel)
                  return plugin.cancel({
                    slot: "work",
                    requestId: message.cancel,
                  });
                return (await plugin.run({ ...message, requestId: message.id }))
                  .result;
              },
            },
          },
        };
      }
      const session =
        platform === "Windows" ? windowsSession(bridge, 2000) : plugin;
      const request = (input, signal) =>
        platform === "Mac"
          ? macRequest("webcatalog", input, signal)
          : mobileCatalog(input, signal, session, { mapRequest });
      const ctrl = new AbortController();
      const old = assert.rejects(request(map, ctrl.signal), {
        name: "AbortError",
      });
      await tick();
      ctrl.abort();
      const save = request(edit);
      await tick();
      const beforeStop = calls.slice();
      held.resolve({ result: { status: "idle" } });
      await old;
      assert.deepEqual(await save, value);
      assert.ok(calls[0][2]);
      assert.deepEqual(beforeStop, [
        ["mapCuts", "work", calls[0][2]],
        ["cancel", "work", calls[0][2]],
      ]);
      assert.deepEqual(
        calls.slice(2).map(([action]) => action),
        ["favorite", "inspect"],
      );
    },
  );
}

test("new viewport retires stale tile read without cancelling a queued write", async () => {
  const calls = [];
  const tiles = Promise.withResolvers();
  const plugin = {
    async run({ input }) {
      calls.push(input.patch?.inspect ? "inspect" : input.action);
      if (input.action === "tiles") return tiles.promise;
      return { result: { status: "ready", value, changed: true } };
    },
    cancel() {
      calls.push("cancel");
    },
  };
  const request = (input) => mobileCatalog(input, null, plugin, { mapRequest });
  await request(map);
  const old = request({ ...map, tiles: true });
  await tick();
  const save = request(edit);
  const latest = request({ ...map, spaces: ["A02"] });
  await tick();
  const beforeStop = calls.slice();
  tiles.resolve({ result: { status: "ready" } });
  const results = await Promise.all([old, save, latest]);
  assert.deepEqual(beforeStop, ["mapCuts", "tiles", "cancel"]);
  assert.equal(results[0].status, "idle");
  assert.deepEqual(calls.slice(3), ["favorite", "inspect", "mapCuts"]);
});

test("abort during favorite still drains confirmation before a new map", async () => {
  const calls = [];
  const ctrl = new AbortController();
  const gate = Promise.withResolvers();
  const plugin = {
    async run({ input }) {
      calls.push(input.patch?.inspect ? "inspect" : input.action);
      if (input.patch?.inspect) await gate.promise;
      else if (input.action === "favorite") ctrl.abort();
      return { result: { status: "ready", value, changed: true } };
    },
    cancel() {
      calls.push("cancel");
    },
  };
  const write = assert.rejects(
    mobileCatalog(edit, ctrl.signal, plugin, { mapRequest }),
    { name: "AbortError" },
  );
  const next = mobileCatalog(map, null, plugin, { mapRequest });
  await tick();
  const beforeConfirmation = calls.slice();
  gate.resolve();
  await Promise.all([write, next]);
  assert.deepEqual(beforeConfirmation, ["favorite", "inspect"]);
  assert.deepEqual(calls, ["favorite", "inspect", "mapCuts"]);
});
