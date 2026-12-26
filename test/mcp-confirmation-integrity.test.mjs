import assert from "node:assert/strict";
import test from "node:test";
import { dispatchTool } from "../src/agent.js";

for (const [name, args] of [
  ["edit_favorite", { color: 5 }],
  ["set_mark", { marked: true }],
]) {
  test(
    name + " distinguishes confirmed remote writes from local failure",
    async (t) => {
      const calls = [];
      const booth = { id: "local", webId: "123" };
      t.mock.method(globalThis, "fetch", async () => {
        calls.push("remote");
        return Response.json({
          webId: booth.webId,
          marked: true,
          color: 5,
          circleNote: "",
        });
      });
      const ctx = {
        t: { booths: [booth] },
        writable: true,
        isLocal: true,
        async api(path) {
          calls.push(path);
          if (name === "set_mark") return { favoritePending: { revision: 2 } };
          throw Error("disk full");
        },
        async load() {
          calls.push("refresh");
          if (name === "edit_favorite") throw Error("refresh unavailable");
        },
      };
      await assert.rejects(
        dispatchTool(name, { id: booth.id, ...args }, ctx),
        name === "set_mark"
          ? /官网已确认修改.*本地同步未完成.*再次修改/
          : /官网已确认修改.*本地同步未完成.*disk full/,
      );
      assert.deepEqual(calls, ["remote", "confirmed/local", "refresh"]);
    },
  );
}
