import test from "node:test";
import assert from "node:assert/strict";
import * as bridge from "../src/browserTools.js";

function runtime(t, sendMessage) {
  const saved = globalThis.chrome;
  globalThis.chrome = { runtime: { sendMessage } };
  t.after(() => {
    if (saved === undefined) delete globalThis.chrome;
    else globalThis.chrome = saved;
  });
}

const communication = {
  code: "extensionCommunication",
  message: "与 CMComp 扩展通信失败，请重试。",
};

test("extension interruption can be retried without reinstalling", async (t) => {
  let calls = 0;
  runtime(t, async (_, body) => {
    assert.equal(body.action, "status");
    if (++calls < 3)
      throw Error("The message port closed before a response was received.");
    return { enabled: true, directoryPages: true };
  });
  await assert.rejects(bridge.connectExtension("en"), communication);
  await assert.rejects(bridge.probeExtensionStatus(), communication);
  await bridge.connectExtension("en");
  assert.equal(calls, 3);
});

test("extension status timeout and no response preserve the retry path", async (t) => {
  const timeout = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => timeout.signal);
  runtime(t, () => new Promise(() => {}));
  const pending = bridge.connectExtension("en");
  timeout.abort(new DOMException("timeout", "TimeoutError"));
  await assert.rejects(pending, communication);
  t.mock.restoreAll();
  globalThis.chrome.runtime.sendMessage = async () => undefined;
  await assert.rejects(bridge.probeExtensionStatus(), communication);
});

test("missing runtime and missing receiver are distinct from disabled grants", async (t) => {
  runtime(t, undefined);
  assert.equal(await bridge.probeExtensionStatus(), null);
  globalThis.chrome.runtime.sendMessage = async () => {
    throw Error(
      "Could not establish connection. Receiving end does not exist.",
    );
  };
  assert.equal(await bridge.probeExtensionStatus(), null);
  await assert.rejects(bridge.connectExtension("en"), /请在同一桌面浏览器安装/);
  globalThis.chrome.runtime.sendMessage = async () => ({
    enabled: false,
    directoryPages: true,
  });
  assert.deepEqual(await bridge.probeExtensionStatus(), {
    enabled: false,
    directoryPages: true,
  });
  assert.equal(await bridge.probeExtension(), false);
});

test("caller abort and explicit extension errors survive probing", async (t) => {
  runtime(t, () => new Promise(() => {}));
  const caller = new AbortController();
  const pending = bridge.probeExtensionStatus(caller.signal);
  caller.abort(Error("cancel"));
  await assert.rejects(pending, (error) => error === caller.signal.reason);
  globalThis.chrome.runtime.sendMessage = async () => ({ error: "denied" });
  await assert.rejects(bridge.connectExtension("en"), { code: "denied" });
});

test("a failed connection request is never replayed without a user retry", async (t) => {
  const calls = [];
  runtime(t, (_, { action }) => {
    calls.push(action);
    if (action === "status")
      return Promise.resolve({ enabled: false, directoryPages: true });
    throw Error("Extension context invalidated.");
  });
  await assert.rejects(bridge.connectExtension("en"), communication);
  assert.deepEqual(calls, ["status", "connect"]);
});
