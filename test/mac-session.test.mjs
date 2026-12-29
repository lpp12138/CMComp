import test from "node:test";
import assert from "node:assert/strict";
import { agentRequest } from "../src/agent.js";
import { createGateway } from "../agent/gateway.mjs";

test("Mac shell keeps Circle, X and menu requests out of the browser service even when the native channel fails", async (t) => {
  globalThis.cmcompNativeLinks = true;
  const calls = [];
  const controller = new AbortController();
  let reading = Promise.withResolvers();
  let pending = Promise.withResolvers();
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(String(url));
    throw Error("offline");
  });
  t.after(() => {
    delete globalThis.webkit;
    delete globalThis.cmcompNativeLinks;
  });
  const url = "https://webcatalog.circle.ms/circle/list?day=3&view=web";
  globalThis.webkit = {
    messageHandlers: {
      cmcompSession: {
        async postMessage(r) {
          calls.push(r);
          if (r.cancel) {
            pending.resolve({ status: "idle" });
            return true;
          }
          if (r.slot === "list" && r.input.action === "resume" && !r.url)
            return { status: "idle" };
          if (r.input.action === "next") {
            reading.resolve();
            return pending.promise;
          }
          if (r.slot === "profile") return { feed: [] };
          if (r.slot === "post") return { post: null };
          return { status: "ready", rows: [], url };
        },
      },
    },
  };
  const dir = { directory: true, directoryUrl: url };
  await agentRequest("webcatalog", { ...dir, action: "resume" });
  assert.equal(calls.at(-1).url, url);
  const next = agentRequest(
    "webcatalog",
    { ...dir, action: "next", offset: 100 },
    controller.signal,
  );
  await reading.promise;
  assert.equal(calls.at(-1).input.offset, 100);
  const id = calls.at(-1).id;
  controller.abort();
  await assert.rejects(next, { name: "AbortError" });
  assert.equal(calls.at(-1).cancel, id);
  await agentRequest("webcatalog", { ...dir, action: "search", day: 2 });
  assert.match(calls.at(-1).url, /day=2/);
  await agentRequest("webcatalog", {
    action: "mapCuts",
    day: 1,
    block: "A",
    spaces: ["A01"],
  });
  assert.equal(calls.at(-1).slot, "work");
  await agentRequest("webcatalog", { action: "companies" });
  assert.equal(calls.at(-1).slot, "companies");
  await agentRequest("x", { action: "status" });
  assert.equal(calls.at(-1).slot, "x");
  await agentRequest("scan", {
    event: "C109",
    booths: [{ id: "1", socialUrl: "https://x.com/fixture" }],
  });
  assert.equal(calls.at(-1).slot, "profile");
  await agentRequest("menus", { links: ["https://x.com/fixture/status/123"] });
  assert.equal(calls.at(-1).slot, "post");
  delete globalThis.webkit;
  await assert.rejects(
    agentRequest("webcatalog", { action: "resume" }),
    /内置网页/,
  );
  assert.equal(
    requests.some((url) => url.includes("/api/agent/")),
    false,
  );
});

test("Mac user agent cannot reach Playwright through stale app routes", async () => {
  const api = createGateway();
  try {
    for (const route of ["x", "scan", "menus", "webcatalog"]) {
      const req = {
        socket: { remoteAddress: "127.0.0.1" },
        headers: {
          host: "127.0.0.1:4317",
          "user-agent": "Mozilla/5.0 CMCompMac/1",
        },
      };
      const code = await api.handle(
        req,
        {},
        "/api/agent/" + route,
        (status) => status,
      );
      assert.equal(code, 409);
    }
  } finally {
    await api.close();
  }
});

test("sign-in preserves the last date selected from cache without navigating away from login", async (t) => {
  const { mobileCatalog } = await import("../src/mobileCatalog.js");
  const url = "https://webcatalog.circle.ms/circle/list?day=1&view=web";
  const calls = [];
  let connected = false;
  const plugin = {
    async run(request) {
      calls.push(request);
      return {
        result: connected
          ? { status: "ready", rows: [], url: request.url || url }
          : { status: "login" },
      };
    },
  };
  const run = (action, day) =>
    mobileCatalog(
      { action, day, directory: true, directoryUrl: url },
      null,
      plugin,
      {},
    );
  assert.equal((await run("resume")).status, "login");
  await run("search", 2);
  await run("search", 3);
  assert.equal(calls.length, 1);
  assert.equal((await run("watch")).status, "login");
  assert.equal(calls.at(-1).url, undefined);
  connected = true;
  const result = await run("watch");
  assert.equal(new URL(result.url).searchParams.get("day"), "3");
  assert.equal(calls.at(-1).input.offset, 0);
  assert.equal(calls.at(-1).input.directory, true);
  assert.deepEqual(
    calls.filter((c) => c.url).map((c) => c.url),
    [result.url],
  );
});

test("a sleeping Mac directory silently rechecks its own prefix after release", async (t) => {
  const { macRequest } = await import("../src/macSession.js");
  const calls = [];
  const url = "https://webcatalog.circle.ms/circle/list?day=2&view=web";
  globalThis.webkit = {
    messageHandlers: {
      cmcompSession: {
        async postMessage(request) {
          calls.push(request);
          if (!request.url) return { status: "released" };
          return { status: "ready", atStart: true, pageSize: 100, url };
        },
      },
    },
  };
  t.after(() => delete globalThis.webkit);
  for (const action of ["watch", "next"]) {
    const result = await macRequest("webcatalog", {
      action,
      directory: true,
      directoryUrl: url,
      offset: 2800,
      focusId: "2899",
    });
    assert.equal(result.restarted, true);
    assert.equal(result.atStart, true);
    const [check, reload] = calls.splice(0);
    assert.equal(check.input.canResume, true);
    assert.equal(check.input.offset, 2800);
    assert.equal(reload.url, url);
    assert.equal(reload.input.action, "resume");
    assert.equal(reload.input.offset, 0);
    assert.equal(reload.input.focusId, undefined);
    assert.equal(reload.show, false);
  }
  const invalid = await macRequest("webcatalog", {
    action: "watch",
    directory: true,
    directoryUrl: "https://example.com/circle/list",
  });
  assert.equal(invalid.status, "idle");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, undefined);
});

test("release-26 Mac uses work on the wire and keeps profile reads independent of map and artwork", async t => {
  const { macRequest } = await import("../src/macSession.js");
  const gate = Promise.withResolvers();
  const calls = [];
  globalThis.cmcompDetailReader = true;
  globalThis.webkit = { messageHandlers: { cmcompSession: {
    async postMessage({slot, input}) {
      if (slot !== "work") throw Error("无效的网页请求");
      // release-26 dispatches only profileId to its detached detail view.
      const kind = input.target.profileId ? "profile" : input.target.spaces[0];
      calls.push(kind);
      if (kind === "ケ54") await gate.promise;
      return { status: "ready", rows: [] };
    },
  } } };
  t.after(() => {
    gate.resolve();
    delete globalThis.webkit;
    delete globalThis.cmcompDetailReader;
  });
  const read = patch => macRequest("webcatalog", {
    action: "mapCuts", day: 1, spaces: ["ケ54"], ...patch,
  });
  const artwork = read({ detailCut: true, force: true });
  const map = read({ spaces: ["ケ55"] });
  const profile = read({ profileId: "941" });
  const settled = Promise.all([artwork, map, profile]);
  settled.catch(() => {});
  await new Promise(setImmediate);
  assert.deepEqual(calls, ["ケ54", "profile"]);
  gate.resolve();
  assert.ok((await settled).every(result => result.status === "ready"));
  assert.deepEqual(calls, ["ケ54", "profile", "ケ55"]);
});
