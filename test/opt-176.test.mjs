import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../extension/worker.js", import.meta.url), "utf8");

async function exercise(changes, cancel, status = null) {
  const controller = new AbortController();
  const removed = [];
  const event = { addListener() {}, removeListener() {} };
  let tab;
  const chrome = {
    tabs: {
      onUpdated: event,
      onRemoved: event,
      async create(input) {
        tab = { id: 71, status: "complete", ...input };
        return { ...tab };
      },
      async get() {
        if (!tab) throw Error("closed");
        return { ...tab };
      },
      async remove(id) {
        removed.push(id);
      },
    },
    scripting: {
      async executeScript(input) {
        if (input.args) return [];
        tab = changes === null ? null : { ...tab, ...changes };
        if (cancel) controller.abort();
        return [{ result: { feed: [], post: {} } }];
      },
    },
    runtime: { onMessageExternal: event },
    action: { onClicked: event, setBadgeText() {}, setTitle() {} },
  };
  const read = vm.runInNewContext(source + "\nread", {
    chrome, AbortSignal, URL, importScripts() {},
  });
  await read("Example", controller.signal, status);
  return removed;
}

for (const cancel of [false, true]) {
  const mode = cancel ? "abort" : "completion";
  test(`X reader preserves user tabs on ${mode}`, async () => {
    for (const changes of [
      { active: true },
      { pendingUrl: "https://x.com/other" },
      { url: "https://x.com/Example/followers" },
      { url: "https://other.example/Example" },
      { url: undefined },
      null,
    ]) assert.deepEqual(await exercise(changes, cancel), []);
    for (const url of [
      "https://x.com/name/status/1234",
      "https://x.com/name/status/123/photo/1",
    ]) assert.deepEqual(await exercise({ url }, cancel, "123"), []);
  });

  test(`X reader closes only its background tab once on ${mode}`, async () => {
    assert.deepEqual(await exercise({}, cancel), [71]);
    assert.deepEqual(await exercise({
      url: "about:blank", pendingUrl: "https://x.com/example",
    }, cancel), [71]);
    assert.deepEqual(await exercise({}, cancel, "123"), [71]);
    assert.deepEqual(await exercise({
      url: "https://x.com/name/status/123?s=20",
    }, cancel, "123"), [71]);
  });
}
