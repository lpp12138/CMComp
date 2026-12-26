import assert from "node:assert/strict";
import test from "node:test";
import { browserRequest } from "../src/browserTools.js";

test("legacy extensions never receive assistant search or watch on the user's directory", async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "chrome");
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "chrome", original);
    else delete globalThis.chrome;
  });

  const calls = [];
  const status = { enabled: true, directoryPages: true };
  globalThis.chrome = {
    runtime: {
      async sendMessage(_id, message) {
        calls.push(structuredClone(message));
        return message.action === "status" ? status : { status: "empty" };
      },
    },
  };

  const chat = { query: "助手", day: 2, chat: true, known: {} };
  for (const action of ["search", "watch"]) {
    await assert.rejects(
      browserRequest("webcatalog", { ...chat, action }),
      /请更新 CMComp 扩展/,
    );
    assert.deepEqual(calls.splice(0), [{ action: "status" }]);
  }

  const manual = { action: "search", query: "目录", day: 1 };
  await browserRequest("webcatalog", manual);
  assert.deepEqual(calls.splice(0), [{ action: "catalog", input: manual }]);

  status.chatReader = true;
  for (const action of ["search", "watch"]) {
    await browserRequest("webcatalog", { ...chat, action });
    assert.deepEqual(calls.splice(0), [
      { action: "status" },
      { action: "catalog", input: { ...chat, action } },
    ]);
  }
});
