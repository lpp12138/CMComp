import test from "node:test";
import assert from "node:assert/strict";
import { settings, saveSettings } from "../src/agent.js";

test("model session keys stay with their provider across tabs and reloads", () => {
  globalThis.localStorage = {};
  const first = (globalThis.sessionStorage = {});
  const a = { base: "https://a.invalid", key: "a", model: "one" };
  saveSettings(a);
  globalThis.sessionStorage = {};
  saveSettings({ base: "https://b.invalid", key: "b", model: "two" });
  globalThis.sessionStorage = first;
  for (const [k, v] of Object.entries(a)) assert.equal(settings()[k], v);
  sessionStorage["cmcomp.agent"] = JSON.stringify({ key: "legacy" });
  assert.equal(settings().key, undefined);
});

test("model and MCP keys have independent lifetimes", () => {
  globalThis.localStorage = {};
  for (const remember of [false, true])
    for (const rememberBridge of [false, true]) {
      globalThis.sessionStorage = {};
      saveSettings({ remember, rememberBridge, key: "model", bridgeKey: "mcp" });
      assert.equal(settings().key, "model");
      assert.equal(settings().bridgeKey, "mcp");
      globalThis.sessionStorage = {};
      assert.equal(settings().key, remember ? "model" : undefined);
      assert.equal(settings().bridgeKey, rememberBridge ? "mcp" : undefined);
    }
});
