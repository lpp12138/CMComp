import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  directoryPaint,
  directorySize,
  parseCard,
  readCards,
  catalogPanel,
} from "../agent/webcatalog.mjs";
import { reader } from "../scripts/mobile-reader.mjs";
import { mobileCatalog } from "../src/mobileCatalog.js";
import { windowsSession } from "../src/windowsSession.js";
import { browserRequest } from "../src/browserTools.js";
import { createGateway } from "../agent/gateway.mjs";

const url = "https://webcatalog.circle.ms/circle/list?day=1&view=web";
function directory() {
  let count = 100;
  const list = {
    scrollTop: 0,
    scrollHeight: 10000,
    clientHeight: 500,
    scrollBy() {
      count = Math.min(203, count + 100);
    },
    querySelectorAll: () => [],
  };
  const cards = Array.from({ length: 203 }, (_, i) => ({
    getAttribute: () => String(i + 1),
    parentElement: list,
    getBoundingClientRect: () => ({
      width: 100,
      height: 100,
      top: i * 100,
      bottom: i * 100 + 100,
      left: 0,
      right: 100,
    }),
    querySelectorAll: () => [],
    querySelector(selector) {
      if (selector === "button.menu-favorite" && i === 189)
        return { className: "text-favorite3" };
      const text =
        selector === ".circle-name"
          ? "Circle " + (i + 1)
          : selector === ".circle-placement"
            ? "1日目 東「ア」16a"
            : "";
      return text ? { innerText: text, textContent: text } : null;
    },
  }));
  return {
    location: new URL(url),
    URL,
    CSS: { escape: String },
    innerWidth: 800,
    innerHeight: 500,
    requestAnimationFrame: (fn) => fn(),
    setTimeout,
    document: {
      scrollingElement: list,
      querySelector: (selector) =>
        selector.startsWith("[data-webcatalog-wcid]") ? cards[0] : null,
      querySelectorAll: () => cards.slice(0, count),
    },
  };
}

function extension(scope, inject, tab = { id: 1, url, status: "complete" }) {
  const session = {};
  const chrome = {
    webRequest: { onCompleted: { addListener() {} } },
    storage: {
      session: {
        get: async () => ({ ...session }),
        set: async (values) => Object.assign(session, values),
      },
    },
    windows: { update: async () => {} },
    tabs: {
      create: async (options) => {
        assert.equal(options.active, false);
        return Object.assign(tab, options);
      },
      update: async (_, options) => Object.assign(tab, options),
      get: async () => ({ ...tab }),
    },
    scripting: {
      async executeScript({ func, args }) {
        const result = await (inject?.(func, args[0]) ??
          runInNewContext("(" + func.toString() + ")(arg)", {
            ...scope,
            arg: args[0],
          }));
        return [{ result }];
      },
    },
  };
  const env = {
    chrome,
    URL,
    setTimeout,
    directorySize,
    directoryPaint,
    parseCard,
    readCards,
    catalogPanel,
  };
  runInNewContext(
    readFileSync(new URL("../extension/catalog.js", import.meta.url), "utf8"),
    env,
  );
  return env.cmcompCatalog;
}

for (const platform of ["native", "extension"]) {
  test(
    platform +
      " reads whole batches without advancing on watch or moving favorites",
    async () => {
      const scope = directory();
      const run =
        platform === "extension"
          ? extension(scope)
          : (input) =>
              runInNewContext(
                "(async()=>{" + reader.script + "\nreturn read(input)})()",
                { ...scope, input },
              );
      const input = { directory: true, directoryUrl: url, day: 1 };
      const ids = [];
      for (const offset of [0, 100, 200]) {
        const frame = await run({
          ...input,
          action: offset ? "next" : "resume",
          offset,
        });
        assert.equal(frame.pageSize, 100);
        assert.equal(frame.more, offset < 200);
        assert.equal(frame.rows.length, offset === 200 ? 3 : 100);
        ids.push(...frame.visibleIds);
        assert.equal(
          frame.rows.find((row) => row.favoriteColor)?.webId,
          offset === 100 ? "190" : undefined,
        );
        const known = Object.fromEntries(
          frame.rows.map((row) => [row.webId, row.revision]),
        );
        const watched = await run({ ...input, action: "watch", offset, known });
        assert.deepEqual([...watched.visibleIds], [...frame.visibleIds]);
        assert.equal(watched.rows.length, 0);
      }
      assert.deepEqual(
        ids,
        Array.from({ length: 203 }, (_, i) => String(i + 1)),
      );
    },
  );
}

test(
  "extension day switch interrupts an outstanding read before its timeout",
  { timeout: 2000 },
  async () => {
    const held = Promise.withResolvers(),
      started = Promise.withResolvers();
    let pause = true;
    const run = extension(directory(), (func) => {
      if (func.name === "directoryPaint" && pause) {
        pause = false;
        started.resolve();
        return held.promise;
      }
    });
    const search = (day) => run({ action: "search", directory: true, day });
    const first = assert.rejects(search(1), /已切换/);
    await started.promise;
    const result = await search(2);
    assert.equal(new URL(result.url).searchParams.get("day"), "2");
    held.resolve(true);
    await first;
  },
);

test(
  "Windows and Capacitor cancel only the old pending list request",
  { timeout: 2000 },
  async () => {
    for (const windows of [false, true]) {
      const started = Promise.withResolvers(),
        held = Promise.withResolvers();
      const bridge = new EventTarget();
      let cancelled;
      const plugin = {
        async run(request) {
          if (request.url.includes("day=1")) {
            started.resolve(request.requestId);
            return held.promise;
          }
          return { result: { status: "ready", url: request.url } };
        },
        async cancel({ slot, requestId }) {
          assert.equal(slot, "list");
          cancelled = requestId;
          held.resolve({ result: { status: "idle" } });
        },
      };
      bridge.postMessage = async (request) => {
        if (request.input.action === "cancel")
          return plugin.cancel({ slot: request.slot, requestId: request.id });
        const { result } = await plugin.run(request);
        bridge.dispatchEvent(
          new MessageEvent("message", { data: { id: request.id, result } }),
        );
      };
      const session = windows ? windowsSession(bridge, 1000) : plugin;
      const ctrl = new AbortController();
      const search = (day, signal) =>
        mobileCatalog(
          { directory: true, action: "search", day },
          signal,
          session,
          reader,
        );
      const first = assert.rejects(search(1, ctrl.signal), {
        name: "AbortError",
      });
      const id = await started.promise;
      ctrl.abort();
      const second = await search(2);
      await first;
      assert.ok(id);
      assert.equal(cancelled, id);
      assert.match(second.url, /day=2/);
    }
  },
);

test("web refuses legacy viewport-only extensions and local browser launch fallback", async (t) => {
  globalThis.chrome = {
    runtime: {
      sendMessage: async (_, req) => {
        assert.equal(req.action, "status");
        return { enabled: true };
      },
    },
  };
  t.after(() => delete globalThis.chrome);
  await assert.rejects(
    browserRequest("webcatalog", { action: "resume", directory: true }),
    /更新/,
  );
  const gateway = createGateway();
  t.after(() => gateway.close());
  const req = {
    socket: { remoteAddress: "127.0.0.1" },
    headers: { host: "localhost:4317", "content-type": "application/json" },
    method: "POST",
  };
  const status = await gateway.handle(
    req,
    { once() {} },
    "/api/agent/webcatalog",
    (code) => code,
    async () => ({ action: "resume" }),
  );
  assert.equal(status, 409);
});

test("the extension returns to the chosen day after the sign-in redirect", async () => {
  const tab = { id: 1, url, status: "complete" };
  let login = true;
  const run = extension(
    directory(),
    (func) => {
      if (login && func.name === "readCards") return { total: 0, login: true };
    },
    tab,
  );
  const input = { directory: true, directoryUrl: url };
  const first = await run({ ...input, action: "search", day: 1 });
  assert.equal(first.status, "login");
  tab.url = "https://auth2.circle.ms/Account/Login";
  const during = await run({ ...input, action: "search", day: 2 });
  assert.equal(during.status, "login");
  assert.equal(tab.url, "https://auth2.circle.ms/Account/Login");
  tab.url = url;
  login = false;
  const result = await run({ ...input, action: "watch" });
  assert.equal(result.rows.length, 100);
  assert.equal(new URL(result.url).searchParams.get("day"), "2");
});
