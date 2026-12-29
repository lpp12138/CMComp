import test from "node:test";
import assert from "node:assert/strict";
import { reader } from "../scripts/mobile-reader.mjs";
import { mobileCatalog } from "../src/mobileCatalog.js";

test("mobile serializes each page, skips stale map requests and propagates 429", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 100000 });
  const trace = [];
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  const plugin = {
    async run({ slot, url }) {
      trace.push([slot, url]);
      if (slot === "list") return { result: { status: "limited" } };
      if (trace.length === 1) {
        started.resolve();
        await pending.promise;
      }
      return { result: { status: "ready", rows: [] } };
    },
  };
  const load = (space, signal) =>
    mobileCatalog(
      { action: "mapCuts", day: 1, spaces: [space] },
      signal,
      plugin,
      reader,
    );
  const ctrl = new AbortController();
  const first = load("J31", ctrl.signal);
  await started.promise;
  ctrl.abort();
  const second = load("J32"),
    third = load("J33");
  await assert.rejects(
    mobileCatalog({ action: "search" }, null, plugin, reader),
    /已限流/,
  );
  assert.deepEqual(
    trace.map((t) => t[0]),
    ["work", "list"],
  );
  pending.resolve();
  await assert.rejects(first, { name: "AbortError" });
  assert.equal((await second).status, "idle");
  await assert.rejects(third, /请在 60 秒后/);
  assert.equal(trace.length, 2);
  t.mock.timers.tick(60000);
  assert.equal((await load("J33")).status, "ready");
  assert.equal(trace.length, 3);
});

test("native visible cuts honor both forms of Retry-After across slots", async (t) => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ["Date"], now });
  const { mobileCatalog: read } = await import("../src/mobileCatalog.js?cooldown");
  const input = { action: "mapCuts", visibleCuts: true, day: 1, spaces: ["J31"] };
  let calls = 0;
  const run = async () => {
    calls++;
    const retryAfter = ["7", new Date(now + 17000).toUTCString()][calls - 1];
    return { result: retryAfter ? { status: "limited", retryAfter } : { status: "ready" } };
  };
  const load = (body = input) => read(body, null, { run }, reader);
  await assert.rejects(load(), { status: 429, retryAfter: 7 });
  t.mock.timers.tick(6000);
  await assert.rejects(load({ action: "watch" }), { status: 429, retryAfter: 1 });
  assert.equal(calls, 1);
  t.mock.timers.tick(1000);
  await assert.rejects(load(), { status: 429, retryAfter: 10 });
  t.mock.timers.tick(10000);
  assert.equal((await load()).status, "ready");
  assert.equal(calls, 3);
});

test("mobile app reads synthetic Circle pages, retains scroll and verifies favorite changes", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium)
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel });
        break;
      } catch {}
    }
  if (!browser) return t.skip("Chromium unavailable");
  t.after(() => browser.close());
  const context = await browser.newContext({
    offline: true,
    viewport: { width: 390, height: 450 },
  });
  await context.addInitScript(() => {
    delete URL.parse;
  });
  const csv = "Header,ComicMarketCD-ROMCatalog,109";
  const favorite = '<a href="data:text/csv,' + csv + '">CSVを保存</a>';
  const list = `<!doctype html><style>body{margin:0}[data-webcatalog-wcid]{height:460px}</style>
   <div data-webcatalog-wcid="43">
    <button class="menu-favorite text-favorite3"></button>
    <button class="circle-favorite-menu-button" onclick="document.querySelector('section').hidden=false">+</button>
    <div>2日目 西「え」17ab</div><div>Test</div><a href="https://example.org/">Homepage</a>
   </div>
   <div data-webcatalog-wcid="44"><div>2日目 西「え」18a</div><div>More</div></div>
   <section hidden class="menu-favorite-card-root"><textarea></textarea>
    <i class="favorite-color-icon text-favorite4"></i>
    <button id="closeMemo"><span>閉じる</span></button>
   </section><script>const memo=document.querySelector("textarea");
    const heart=document.querySelector(".menu-favorite");
    memo.value=localStorage.memo||"";
    // A background WKWebView exposes textContent but no innerText.
    const closeMemoButton=document.querySelector("#closeMemo");
    Object.defineProperty(closeMemoButton,"innerText",{get:()=>""});
    closeMemoButton.onclick=()=>{
      localStorage.memo=memo.value;
      closeMemoButton.parentElement.hidden=true;
    };
    if(localStorage.color)heart.className="menu-favorite text-favorite"+localStorage.color;
    document.querySelector("i").onclick=()=>{
      const oldMemo=memo.value;
      heart.className="menu-favorite text-favorite4";
      setTimeout(()=>{
        localStorage.color="4";
        localStorage.memo=memo.value=oldMemo;
      },850);
    };</script>`;
  let signedIn = false;
  await context.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: !signedIn
        ? "<input type=password>"
        : r.request().url().endsWith("/user/favorites")
          ? `<a href="/account/login">Sign in</a><script>
                setTimeout(() => document.body.innerHTML = '${favorite}', 420)
              </script>`
          : list,
    }),
  );
  const pages = {},
    calls = [];
  const plugin = {
    async run({ slot, input, url, show }) {
      calls.push({ slot, show, url });
      if (!url && !pages[slot]) return { result: { status: "idle" } };
      const page = (pages[slot] ??= await context.newPage());
      if (url) await page.goto(url);
      return {
        result: await page.evaluate(
          "(async input=>{" +
            reader.script +
            "\nreturn read(input)})(" +
            JSON.stringify(input) +
            ")",
        ),
      };
    },
  };
  const run = (action, fields = {}) =>
    mobileCatalog({ action, ...fields }, null, plugin, reader);
  assert.equal((await run("resume")).status, "login");
  assert.equal(calls.at(-1).show, true);
  const count = calls.length;
  assert.equal((await run("search", { query: "chat", chat: true })).status, "login");
  assert.equal(calls.length, count);
  await pages.list.setContent("<!doctype html><body></body>");
  assert.equal((await run("watch")).status, "login");
  signedIn = true;
  await pages.list.goto("https://webcatalog.circle.ms/");
  assert.equal((await run("watch")).status, "ready");
  const result = await run("search", { day: 2, query: "A & B" });
  assert.equal(calls.at(-1).show, false);
  assert.equal(new URL(result.url).searchParams.get("keyword"), "A & B");
  assert.equal(result.rows[0].space, "え17ab");
  assert.equal((await run("next")).rows.at(-1).name, "More");
  const scroll = await pages.list.evaluate(() => scrollY);
  assert.ok(scroll > 0);
  const answer = await run("search", { chat: true, query: "assistant" });
  assert.equal(calls.at(-1).slot, "chat");
  assert.equal(calls.at(-1).show, false);
  assert.equal((await run("watch", { chat: true })).url, answer.url);
  assert.equal((await run("watch")).url, result.url);
  assert.equal(await pages.list.evaluate(() => scrollY), scroll);
  const map = await run("mapCuts", { spaces: ["え17a"], day: 2 });
  assert.deepEqual(
    map.rows.map((r) => r.webId),
    ["43"],
  );
  assert.equal((await run("refreshFavorites")).csv, csv);
  const edit = {
    day: 2,
    name: "Test",
    webId: "43",
    circleNote: "O'Brien 你好",
  };
  assert.equal((await run("favorite", edit)).circleNote, edit.circleNote);
  assert.equal(
    calls.slice(-2).every((c) => c.slot === "work" && !c.show && !!c.url),
    true,
  );
  // An optimistic heart can precede the response restoring the old memo.
  const beforeEdit = calls.length;
  const cleared = await run("favorite", { ...edit, color: 4, circleNote: "" });
  // Color, guarded memo-only update on a fresh page, final verification.
  assert.equal(calls.length - beforeEdit, 3);
  assert.equal(cleared.color, 4);
  assert.equal(cleared.circleNote, "");
  assert.equal((await run("resume")).status, "ready");
  assert.equal(await pages.list.evaluate(() => scrollY), scroll);
  assert.equal((await run("open")).status, "login");
});

test("background favorites wait for late cards and distinguish a blank timeout", async () => {
  const read = new Function(
    "document",
    "location",
    "Date",
    "setTimeout",
    reader.script +
      "\neditor = async ({ id }) => ({ value: { webId: id } }); return read;",
  );
  for (const delay of [11000, Infinity]) {
    let now = 0;
    const card = {
      getClientRects: () => [{}],
      getAttribute: () => "43",
      innerText: "2日目 西「え」17ab\nTest",
    };
    const run = read(
      {
        body: { innerText: Number.isFinite(delay) ? "WebCatalog" : "" },
        querySelector: (s) =>
          s === "[data-webcatalog-wcid]" && now >= delay ? card : null,
        querySelectorAll: () => (now >= delay ? [card] : []),
      },
      { origin: "https://webcatalog.circle.ms" },
      { now: () => now },
      (resolve, ms) => {
        now += ms;
        resolve();
      },
    );
    const result = await run({
      action: "favorite",
      patch: { webId: "43", inspect: true },
    });
    if (Number.isFinite(delay)) {
      assert.equal(result.value?.webId, "43");
    } else {
      assert.match(result.error, /尚未加载完成/);
      assert.ok(now < 22000);
    }
  }
});

test("native readback verifies the first lookup's identity and marked state for CSV targets", async () => {
  const expected = { webId: "1", marked: true, color: 18, circleNote: "x" };
  for (const mismatch of [
    { webId: "2" },
    { marked: false },
    { marked: undefined },
    { color: 4 },
    { circleNote: "old" },
  ]) {
    const calls = [];
    const plugin = {
      async run({ input, slot, show }) {
        assert.equal(slot, "work");
        assert.equal(show, false);
        calls.push(input.patch);
        return {
          result: input.patch.inspect
            ? { value: { ...expected, ...mismatch } }
            : { value: expected, changed: true },
        };
      },
    };
    await assert.rejects(
      mobileCatalog(
        { action: "favorite", name: "测试", space: "ア16", day: 2, color: 18 },
        null,
        plugin,
        reader,
      ),
      mismatch.color ? /收藏色/ : mismatch.circleNote ? /官网备注/ : /回读/,
    );
    assert.equal(calls.length, 2);
    assert.equal(calls[1].webId, "1");
    assert.equal(calls[1].inspect, true);
  }
});

test("an explicit booth retry rechecks the native session while background cuts stay paused", async () => {
  const { mobileCatalog: read } = await import("../src/mobileCatalog.js?retry");
  const target = { action: "mapCuts", day: 1, spaces: ["オ08"] };
  let attempts = 0;
  const run = async () => ({
    result: { status: ++attempts === 1 ? "login" : "ready", rows: [] },
  });
  const load = (lookup) => read({ ...target, lookup }, null, { run }, reader);
  assert.equal((await load(true)).status, "login");
  assert.equal((await load(false)).status, "login");
  assert.equal(attempts, 1);
  assert.equal((await load(true)).status, "ready");
  assert.equal((await load(false)).status, "ready");
  assert.equal(attempts, 3);
});

test("company login redirect does not suppress circle artwork", async () => {
  const { mobileCatalog: read } = await import("../src/mobileCatalog.js?companyLogin");
  const seen = [];
  const plugin = { run: async ({ slot }) => {
    seen.push(slot);
    return { result: { status: slot === "companies" ? "login" : "ready", rows: [] } };
  }};
  await read({ action: "companies" }, null, plugin, reader);
  const result = await read({ action: "mapCuts", day: 1, spaces: ["オ08"], visibleCuts: true }, null, plugin, reader);
  assert.equal(result.status, "ready");
  assert.deepEqual(seen, ["companies", "work"]);
});

test("detail artwork and list repairs navigate and cancel independently", async () => {
  const { mobileCatalog: read } = await import("../src/mobileCatalog.js?twoReaders");
  const calls = [], cancelled = [];
  const plugin = {
    run({ slot, requestId }) {
      const task = Promise.withResolvers();
      calls.push({ slot, requestId, task });
      return task.promise;
    },
    async cancel({ slot, requestId }) {
      cancelled.push(slot);
      calls.find(c => c.requestId === requestId).task.resolve({ result: { status: "idle" } });
    },
  };
  const load = (detailCut, ctrl) => read({
    action: "mapCuts", day: 1, spaces: ["J31"], visibleCuts: true, detailCut,
  }, ctrl.signal, plugin, reader);
  const a = new AbortController(), b = new AbortController();
  const list = load(false, a), detail = load(true, b);
  await new Promise(setImmediate);
  assert.deepEqual(calls.map(c => c.slot), ["work", "artwork"]);
  assert.deepEqual(cancelled, []);
  b.abort();
  await assert.rejects(detail, { name: "AbortError" });
  const next = load(true, new AbortController());
  await new Promise(setImmediate);
  a.abort();
  await assert.rejects(list, { name: "AbortError" });
  assert.deepEqual(cancelled, ["artwork", "work"]);
  calls[2].task.resolve({ result: { status: "ready" } });
  assert.equal((await next).status, "ready");
});

test("map gestures and sidebar reads do not invalidate each other, including full repair retries", async () => {
  const { mobileCatalog: read } = await import("../src/mobileCatalog.js?repairs");
  const gate = Promise.withResolvers();
  const calls = [];
  const plugin = {
    cancel() { calls.push("cancel"); },
    async run({ input }) {
      calls.push(input.action);
      if (calls.length === 1) await gate.promise;
      return { result: { status: "ready" } };
    },
  };
  const load = patch => read({ action: "mapCuts", day: 1, spaces: ["J31"], ...patch }, new AbortController().signal, plugin, reader);
  const canvas = load({});
  await new Promise(setImmediate);
  const sidebar = load({ visibleCuts: true });
  const retry = load({ repairCuts: true });
  gate.resolve();
  for (const result of await Promise.all([canvas, sidebar, retry])) assert.equal(result.status, "ready");
  assert.deepEqual(calls, ["mapCuts", "mapCuts", "mapCuts"]);
});

test("scrolling past a preview keeps the tile reader warm and discards its late reply", async () => {
  const { mobileCatalog: read } = await import("../src/mobileCatalog.js?warmRepair");
  const gate = Promise.withResolvers();
  const calls = [];
  const plugin = {
    cancel() { calls.push("cancel"); },
    async run({ input }) {
      calls.push(input.action);
      if (calls.length === 2) await gate.promise;
      return { result: { status: "ready" } };
    },
  };
  const load = (patch, signal) => read({ action: "mapCuts", day: 1, spaces: ["J31"], ...patch }, signal, plugin, reader);
  await load({});
  const ctrl = new AbortController();
  const old = load({ tiles: true, visibleCuts: true }, ctrl.signal);
  await new Promise(setImmediate);
  ctrl.abort();
  const next = load({ tiles: true, spaces: ["J32"] });
  gate.resolve();
  await assert.rejects(old, { name: "AbortError" });
  assert.equal((await next).status, "ready");
  assert.deepEqual(calls, ["mapCuts", "tiles", "tiles"]);
});
