import { precacheDirectory } from "../src/precacheDirectory.js";
import { catalogSearchUrl } from "../src/directoryUrl.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  createWebCatalog,
  directoryPaint,
  directorySize,
  parseCard,
  readCards,
  catalogPanel,
} from "../agent/webcatalog.mjs";
import { advanceDirectory } from "../src/feed.js";
import { reader } from "../scripts/mobile-reader.mjs";
import { mobileCatalog } from "../src/mobileCatalog.js";
import { windowsSession } from "../src/windowsSession.js";
import { browserRequest } from "../src/browserTools.js";
import { createGateway } from "../agent/gateway.mjs";

const url = "https://webcatalog.circle.ms/circle/list?day=1&view=web";
function directory(total = 203) {
  let count = Math.min(100, total);
  // Circle renders a sibling trigger while it can append, then removes it.
  const wrapper = {
    get nextElementSibling() {
      return count < total ? { tagName: "DIV" } : null;
    },
  };
  const list = {
    scrollTop: 0,
    scrollHeight: 10000,
    clientHeight: 500,
    scrollBy() {
      count = Math.min(total, count + 100);
    },
    querySelectorAll: () => [],
  };
  const cards = Array.from({ length: total }, (_, i) => ({
    closest: (selector) =>
      selector === ".page-content > div > #p1"
        ? { parentElement: wrapper }
        : null,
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
    webRequest: {
      onCompleted: {
        addListener(fn, filter) {
          if (filter.types.includes("image")) scope.imageResponse = fn;
        },
      },
    },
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
    catalogSearchUrl,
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

function nodeDirectory(scope) {
  const page = {
    url: () => url,
    locator: () => ({ first: () => ({ async waitFor() {} }) }),
    async waitForLoadState() {},
    async evaluate(fn, arg) {
      if (fn !== readCards && fn !== directoryPaint) return true;
      return structuredClone(
        await runInNewContext("(" + fn.toString() + ")(arg)", { ...scope, arg }),
      );
    },
  };
  return createWebCatalog(async () => ({
    pages: () => [page],
    once() {},
  })).run;
}

test("unfiltered prefetch keeps readable cards past an invalid placement across a large directory", async () => {
  const scope = directory(5103);
  scope.location = new URL(catalogSearchUrl("", 0));
  const card = scope.document.querySelectorAll()[50];
  const select = card.querySelector.bind(card);
  card.querySelector = (selector) =>
    selector === ".circle-placement"
      ? { innerText: "未定", textContent: "未定" }
      : select(selector);
  const run = extension(scope);
  const ids = [];
  await assert.rejects(
    precacheDirectory({
      request: (_, input) => run(input),
      onPage: (rows) => ids.push(...rows.map((row) => row.webId)),
    }),
    /未完成/,
  );
  assert.equal(ids.length, 5102);
  assert.deepEqual(
    ids,
    Array.from({ length: 5103 }, (_, i) => String(i + 1)).filter(
      (id) => id !== "51",
    ),
  );
});

for (const platform of ["native", "extension", "node"]) {
  function readerFor(scope) {
    const plugin = {
      run: async ({ input }) => ({
        result: await runInNewContext(
          "(async()=>{" + reader.script + "\nreturn read(input)})()",
          { ...scope, input },
        ),
      }),
    };
    return platform === "extension"
      ? extension(scope)
      : platform === "node"
        ? nodeDirectory(scope)
        : (input) => mobileCatalog(input, null, plugin, reader);
  }
  test(
    platform + " prefetch waits for paced lazy cuts before advancing",
    async () => {
      const scope = directory(100);
      const batches = [];
      let pending = [];
      const banner = {
        src: "https://example.org/Spa/CachedImage/banner",
        loading: "lazy",
        complete: false,
      };
      const cards = scope.document.querySelectorAll();
      for (const [i, card] of cards.slice(80).entries()) {
        const img = {
          src: scope.location.origin + "/Spa/CachedImage/" + i,
          complete: false,
          clientWidth: 50,
          clientHeight: 70,
          naturalWidth: 50,
          naturalHeight: 70,
          get loading() {
            return this.active ? "eager" : "lazy";
          },
          set loading(value) {
            assert.equal(value, "eager");
            this.active = true;
            pending.push(this);
          },
        };
        card.querySelectorAll = (selector) =>
          selector === "img" ? [img, banner] : [];
      }
      scope.setTimeout = (callback, delay) => {
        if (pending.length) {
          assert.ok(delay >= 400);
          batches.push(pending.length);
          pending.splice(0).forEach((img) => {
            img.complete = true;
          });
        }
        callback();
      };
      scope.document.createElement = () => ({
        getContext: () => ({ drawImage() {} }),
        toDataURL: () => "data:image/jpeg;base64,YQ==",
      });
      const run = readerFor(scope);
      const page = await run({
        action: "search",
        directory: true,
        day: 1,
        precacheCuts: true,
        directoryUrl: url,
      });
      assert.deepEqual(batches, [8, 8, 4]);
      assert.equal(banner.loading, "lazy");
      assert.equal(page.rows.filter((row) => row.images.length).length, 20);
    },
  );

  test(platform + " prefetch reads unvisited Circle pages in order", async () => {
    const scope = directory(203);
    const run = readerFor(scope);
    const pages = [];
    const count = await precacheDirectory({
      day: 1,
      request: (_, input) => run(input),
      onPage: (rows) => pages.push(rows.map((row) => row.webId)),
    });
    assert.equal(count, 203);
    assert.deepEqual(pages.map((p) => p.length), [100, 100, 3]);
    assert.deepEqual(pages.flat(), Array.from({ length: 203 }, (_, i) => String(i + 1)));
  });

  test(platform + " resume returns only complete ordered batches already in this DOM", async () => {
    const scope = directory(300);
    const run = readerFor(scope);
    const request = {
      directory: true, action: "resume", directoryUrl: url, resumeLimit: 300,
    };
    const cold = await run(request);
    assert.equal(cold.verifiedIds, undefined);
    for (const action of ["next", "watch"]) {
      const stale = await run({ ...request, action, offset: 5100 });
      assert.equal(stale.restarted, true);
      assert.equal(stale.atStart, true);
      assert.equal(stale.more, true);
      assert.equal(stale.verifiedIds, undefined);
      assert.equal(scope.document.querySelectorAll().length, 100);
    }
    await run({ ...request, action: "next", offset: 100 });
    const list = scope.document.scrollingElement;
    const query = scope.document.querySelectorAll;
    const scroll = list.scrollBy;
    list.scrollBy = () => {
      scope.document.querySelectorAll = () => query().slice(0, 100);
    };
    const reset = await run({ ...request, action: "next", offset: 200 });
    assert.equal(reset.restarted, true);
    assert.equal(reset.atStart, true);
    assert.equal(reset.visibleIds[0], "1");
    scope.document.querySelectorAll = query;
    list.scrollBy = () => { scope.location.href = url + "&sort=2"; };
    await assert.rejects(run({ ...request, action: "next", offset: 200 }), /其他页面/);
    scope.location.href = url;
    list.scrollBy = scroll;
    await run({ ...request, action: "next", offset: 200 });
    const warm = await run(request);
    const ordered = Array.from({ length: 300 }, (_, i) => String(i + 1));
    assert.deepEqual([...warm.verifiedIds], ordered);
    assert.equal(warm.verifiedMore, false);
    assert.equal(warm.rows.length, 100);
    const restarted = await run({ ...request, action: "next", offset: 5100 });
    assert.equal(restarted.restarted, true);
    assert.deepEqual([...restarted.verifiedIds], ordered);
    assert.equal(restarted.verifiedMore, false);
    const end = await run({ ...request, action: "next", offset: 300 });
    assert.equal(end.restarted, undefined);
    assert.equal(end.more, false);
    assert.equal(end.visibleIds.length, 0);
    const cards = scope.document.querySelectorAll();
    cards[230].querySelector = () => null;
    const partial = await run(request);
    assert.deepEqual([...partial.verifiedIds], ordered.slice(0, 200));
    assert.equal(partial.verifiedMore, true);
    cards[151].getAttribute = () => "100";
    assert.equal((await run(request)).verifiedIds, undefined);
    cards[151].getAttribute = () => "9999";
    assert.equal((await run(request)).verifiedIds[151], "9999");
    scope.location = new URL(url + "&sort=2");
    assert.equal((await run(request)).verifiedIds, undefined);
    if (platform !== "native")
      await assert.rejects(run({ ...request, action: "next", offset: 5100 }), /其他页面/);
  });
}
for (const platform of ["native", "extension"]) {
  test(
    platform + " wakes only nearby official cuts and picks them up on watch",
    async () => {
      const scope = directory(100);
      const cards = scope.document.querySelectorAll();
      const lazy = (src) => ({ src, complete: false, loading: "lazy" });
      const cuts = cards.map((card, i) => {
        const images = [
          lazy(scope.location.origin + "/Spa/CachedImage/" + i),
          lazy(scope.location.origin + "/images/banner"),
          lazy("https://example.org/Spa/CachedImage/" + i),
        ];
        card.querySelectorAll = (selector) =>
          selector === "img" ? images : [];
        card.scrollIntoView = () => {};
        return images;
      });
      scope.document.createElement = () => ({
        getContext: () => ({ drawImage() {} }),
        toDataURL: () => "data:image/jpeg;base64,YQ==",
      });
      const run =
        platform === "extension"
          ? extension(scope)
          : (input) =>
              runInNewContext(
                "(async()=>{" + reader.script + "\nreturn read(input)})()",
                { ...scope, input },
              );
      const input = { directory: true, directoryUrl: url, day: 1 };
      const first = await run({ ...input, action: "resume" });
      assert.equal(first.rows.length, 100);
      assert.equal(first.rows[0].images.length, 0);
      const eager = () => cuts.flat().filter((img) => img.loading === "eager");
      assert.equal(eager().length, 20);
      assert.equal(cuts[0][0].loading, "eager");
      assert.equal(cuts[68][0].loading, "lazy");
      const known = Object.fromEntries(
        first.rows.map((r) => [r.webId, r.revision]),
      );
      const watch = { ...input, action: "watch", focusId: "69", known };
      assert.equal((await run(watch)).rows.length, 0);
      assert.equal(eager().length, 40);
      assert.equal(cuts[68][0].loading, "eager");
      assert.equal(cuts[99][0].loading, "lazy");
      assert.ok(
        cuts.every(
          ([, banner, ad]) =>
            banner.loading === "lazy" && ad.loading === "lazy",
        ),
      );
      Object.assign(cuts[68][0], {
        complete: true,
        clientWidth: 50,
        clientHeight: 70,
        naturalWidth: 50,
        naturalHeight: 70,
      });
      const loaded = await run(watch);
      assert.equal(loaded.rows.length, 1);
      assert.equal(loaded.rows[0].webId, "69");
      assert.equal(loaded.rows[0].images.length, 1);
      assert.equal(eager().length, 40);
      if (platform === "extension") {
        scope.imageResponse({
          statusCode: 429,
          responseHeaders: [{ name: "Retry-After", value: "20" }],
        });
        await run({ ...watch, focusId: "99" });
        assert.equal(eager().length, 40, "cooldown keeps watch passive");
        await assert.rejects(run({ ...input, action: "next" }), /已限流/);
      }
    },
  );
  for (const total of [100, 200, 203])
    test(
      platform +
        " reads " +
        total +
        " ordered entries and stops on the last batch",
      { timeout: 1800 },
      async () => {
        const scope = directory(total);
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
        for (let offset = 0; offset < total; offset += 100) {
          const frame = await run({
            ...input,
            action: offset ? "next" : "resume",
            offset,
          });
          assert.equal(frame.pageSize, 100);
          assert.equal(frame.more, offset + 100 < total);
          assert.equal(frame.rows.length, Math.min(100, total - offset));
          ids.push(...frame.visibleIds);
          assert.equal(
            frame.rows.find((row) => row.favoriteColor)?.webId,
            offset === 100 ? "190" : undefined,
          );
          const known = Object.fromEntries(
            frame.rows.map((row) => [row.webId, row.revision]),
          );
          const watched = await run({
            ...input,
            action: "watch",
            offset,
            known,
          });
          assert.deepEqual([...watched.visibleIds], [...frame.visibleIds]);
          assert.equal(watched.rows.length, 0);
          assert.equal(watched.more, frame.more);
        }
        const stale = await run({ ...input, action: "next", offset: total });
        assert.equal(stale.status, "ready");
        assert.equal(stale.more, false);
        assert.equal(stale.visibleIds.length, 0);
        assert.deepEqual(
          ids,
          Array.from({ length: total }, (_, i) => String(i + 1)),
        );
      },
    );
}

for (const stage of ["directoryPaint", "readCards"])
  test(
    `extension day switch interrupts an outstanding ${stage} before its timeout`,
    { timeout: 2000 },
    async () => {
      const held = Promise.withResolvers(),
        started = Promise.withResolvers();
      let pause = true;
      const run = extension(directory(), (func) => {
        if (func.name === stage && pause) {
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
  "a pending append can finish with no new rows and must not reset the feed",
  { timeout: 1500 },
  async () => {
    const scope = directory(200);
    const wrapper = scope.document
      .querySelector("[data-webcatalog-wcid]")
      .closest(".page-content > div > #p1").parentElement;
    scope.document.scrollingElement.scrollBy = () => {
      Object.defineProperty(wrapper, "nextElementSibling", {
        configurable: true,
        value: { className: "load" },
      });
      setTimeout(
        () =>
          Object.defineProperty(wrapper, "nextElementSibling", { value: null }),
        40,
      );
    };
    const run = extension(scope);
    const input = { directory: true, directoryUrl: url, day: 1 };
    const first = advanceDirectory(
      { ids: [] },
      await run({ ...input, action: "resume" }),
    );
    assert.equal(first.more, true);
    const end = advanceDirectory(
      first,
      await run({ ...input, action: "next", offset: 100 }),
    );
    assert.equal(end.more, false);
    assert.deepEqual(end.ids, first.ids);
    assert.deepEqual(end.order.ends, [100]);
    const watch = await run({ ...input, action: "watch", offset: 0 });
    assert.equal(watch.more, false);
  },
);

test(
  "a keyword search bypasses a pending extension append",
  { timeout: 1500 },
  async () => {
    const pending = Promise.withResolvers();
    const started = Promise.withResolvers();
    const run = extension(directory(200), (func, options) => {
      if (func.name === "readCards" && options.scroll) {
        started.resolve();
        return pending.promise;
      }
    });
    const input = { directory: true, directoryUrl: url, day: 1 };
    await run({ ...input, action: "resume" });
    const next = assert.rejects(
      run({ ...input, action: "next", offset: 100 }),
      /已切换/,
    );
    await started.promise;
    try {
      const result = await run({ action: "search", query: "C109" });
      assert.equal(new URL(result.url).searchParams.get("keyword"), "C109");
      await next;
    } finally {
      pending.resolve(true);
    }
  },
);

test("a mounted later batch stays reachable after the official trigger disappears", () => {
  const scope = directory(200);
  scope.document.scrollingElement.scrollBy();
  const read = (pageStart) =>
    runInNewContext("(" + readCards.toString() + ")(arg)", {
      ...scope,
      arg: { selector: "[data-webcatalog-wcid]", pageStart, limit: 100 },
    });
  assert.equal(read(0).more, true);
  assert.equal(read(100).more, false);
});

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

test("a 429 on an image stops subsequent prefetch batches", async () => {
  const scope = directory(100);
  const photos = scope.document.querySelectorAll().map((card, i) => {
    const img = {
      src: scope.location.origin + "/Spa/CachedImage/" + i,
      loading: "lazy",
      complete: false,
    };
    card.querySelectorAll = () => [img];
    return img;
  });
  let observed,
    disconnected = false;
  scope.PerformanceObserver = class {
    static supportedEntryTypes = ["resource"];
    constructor(report) {
      observed = report;
    }
    observe() {}
    disconnect() {
      disconnected = true;
    }
  };
  scope.setTimeout = (callback) => {
    observed({
      getEntries: () => [{ name: photos[0].src, responseStatus: 429 }],
    });
    callback();
  };
  const run = extension(scope);
  const request = {
    action: "search",
    directory: true,
    day: 1,
    directoryUrl: url,
    precacheCuts: true,
  };
  await assert.rejects(run(request), /已限流/);
  assert.equal(photos.filter((img) => img.loading === "eager").length, 8);
  assert.equal(disconnected, true);
  await assert.rejects(run(request), /已限流/);
});
