import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { extensionManifest } from "../scripts/extension-config.mjs";
import { extensionOrigin } from "../agent/x-extension.mjs";
import { browserRequest, probeExtension } from "../src/browserTools.js";

test("static site extension uses a tab grant and dispatches catalog calls without a relay", async (t) => {
  let clicked, message, removed, updated, checkGrant;
  const sessions = {};
  const sender = {
    tab: { id: 17 },
    url: "https://example.github.io/CMComp/",
    frameId: 0,
  };
  const chrome = {
    tabs: {
      onUpdated: {
        addListener(fn) {
          updated = fn;
        },
      },
      async get(id) {
        if (id === 17) return { id, url: sender.url };
        return { id, url: "https://webcatalog.circle.ms/circle/list" };
      },
      async remove(id) {
        assert.equal(id, 76);
      },
      onRemoved: {
        addListener(fn) {
          removed = fn;
        },
      },
    },
    action: {
      onClicked: {
        addListener(fn) {
          clicked = fn;
        },
      },
      async setBadgeText() {},
      async setTitle() {},
    },
    runtime: {
      getManifest: () =>
        extensionManifest({ GITHUB_REPOSITORY: "Example/CMComp" }),
      onMessageExternal: {
        addListener(fn) {
          message = fn;
        },
      },
      sendMessage(id, req) {
        assert.equal("chrome-extension://" + id, extensionOrigin);
        return new Promise((resolve) => message(req, sender, resolve));
      },
    },
    storage: {
      session: {
        async get() {
          return sessions;
        },
        async set(obj) {
          Object.assign(sessions, obj);
        },
        async remove(key) {
          delete sessions[key];
        },
      },
    },
    scripting: { async executeScript() {} },
  };
  vm.runInNewContext(
    readFileSync(new URL("../extension/worker.js", import.meta.url), "utf8"),
    {
      chrome,
      URL,
      importScripts() {},
      sameReaderURL: (a, b) => a === b,
      cmcompCatalog: async (input, check) => {
        checkGrant = check;
        return { message: input.query };
      },
    },
  );
  globalThis.chrome = chrome;
  t.after(() => delete globalThis.chrome);
  const click = () => clicked({ id: 17, url: sender.url });
  assert.equal(await probeExtension(), false);
  await click();
  assert.equal(await probeExtension(), true);
  assert.equal(
    (await browserRequest("webcatalog", { action: "search", query: "test" }))
      .message,
    "test",
  );
  checkGrant();
  await new Promise((resolve) =>
    message({ action: "disconnect" }, sender, resolve),
  );
  await click();
  assert.throws(checkGrant, /已断开/);
  sender.tab.id = 18;
  assert.equal(await probeExtension(), false);
  sender.tab.id = 17;
  await click();
  assert.equal(await probeExtension(), false);
  await click();
  sessions.mapReader = {
    id: 76,
    url: "https://webcatalog.circle.ms/circle/list",
  };
  await updated(17, { url: "https://other.example/" });
  await removed(17);
  assert.equal(sessions.mapReader, undefined);
  assert.equal(await probeExtension(), false);
});

test("the packaged extension uses only the configured Pages deployment and local hosts", () => {
  const matches = (env) =>
    extensionManifest(env).externally_connectable.matches;
  assert.deepEqual(matches({}), ["http://127.0.0.1/*", "http://localhost/*"]);
  assert.ok(
    matches({ GITHUB_REPOSITORY: "Example/CMComp" }).includes(
      "https://example.github.io/CMComp/*",
    ),
  );
  const custom = matches({
    CMCOMP_PAGES_URL: "https://example.org/app",
    GITHUB_REPOSITORY: "Example/CMComp",
  });
  assert.deepEqual(custom, [...matches({}), "https://example.org/app/*"]);
  assert.deepEqual(matches({}), ["http://127.0.0.1/*", "http://localhost/*"]);
});

test("older extensions never receive automatic map requests", async (t) => {
  const calls = [];
  globalThis.chrome = {
    runtime: {
      async sendMessage(id, req) {
        calls.push(req.action);
        return { enabled: true };
      },
    },
  };
  t.after(() => delete globalThis.chrome);
  assert.equal(
    (await browserRequest("webcatalog", { action: "mapCuts" })).status,
    "updateExtension",
  );
  assert.deepEqual(calls, ["status"]);
});
