import { catalogSearchUrl } from "../src/directoryUrl.js";
import { matches, editor } from "../agent/catalogEditor.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  mapRequest,
  mapTiles,
  parseCard,
  directoryPaint,
  directorySize,
  readCards,
  catalogPanel,
  createWebCatalog,
} from "../agent/webcatalog.mjs";

const source = [
  catalogSearchUrl.toString(),
  matches.toString(),
  editor.toString(),
  mapRequest.toString(),
  mapTiles.toString(),
  parseCard.toString(),
  directoryPaint.toString(),
  "const directorySize = " + directorySize + ";",
  readCards.toString(),
  catalogPanel.toString(),
  readFileSync(new URL("../extension/catalog.js", import.meta.url), "utf8"),
].join("\n");
const origin = "https://webcatalog.circle.ms";

function worker(context) {
  let session = {},
    id = 0,
    response;
  const tabs = new Map(),
    created = [];
  async function get(id) {
    const page = tabs.get(id);
    if (!page) throw Error("closed");
    return {
      id,
      url: page.url(),
      status: "complete",
      windowId: 1,
      active: page.active,
      pendingUrl: page.pendingUrl,
    };
  }
  const chrome = {
    webRequest: {
      onCompleted: {
        addListener(fn) {
          response = fn;
        },
      },
    },
    storage: {
      session: {
        async get() {
          return session;
        },
        async set(patch) {
          session = { ...session, ...patch };
        },
      },
    },
    tabs: {
      get,
      query: async () => Promise.all(Array.from(tabs.keys(), get)),
      async create({ url, active }) {
        assert.equal(new URL(url).origin, origin);
        if (/^\/circle\/\d+$/.test(new URL(url).pathname))
          assert.equal(active, false);
        const page = await context.newPage();
        await page.goto(url);
        tabs.set(++id, page);
        created.push(url);
        return get(id);
      },
      async update(id, { url }) {
        if (url) await tabs.get(id).goto(url);
        return get(id);
      },
      async remove(id) {
        await tabs.get(id).close();
        tabs.delete(id);
      },
    },
    windows: { async update() {} },
    scripting: {
      async executeScript({ target: { tabId }, func, args, world }) {
        if (args[0]?.action === "refreshFavorites") assert.equal(world, "MAIN");
        if (func.name === "mapTiles") assert.equal(world, undefined);
        const page = tabs.get(tabId);
        assert.equal(new URL(page.url()).origin, origin);
        return [{ result: await page.evaluate(func, args[0]) }];
      },
    },
  };
  const env = { chrome, URL, setTimeout };
  runInNewContext(source, env);
  return { run: env.cmcompCatalog, created, tabs, response };
}

test("429 without Retry-After still blocks subsequent navigation", async () => {
  const { run, response } = worker();
  response({ statusCode: 429 });
  await assert.rejects(run({ action: "search" }), /已限流/);
  await assert.rejects(run({ action: "next" }), /已限流/);
});

test("watch never opens tabs, a 429 delays navigation and edits", async () => {
  const { run, response } = worker();
  assert.equal((await run({ action: "watch" })).status, "idle");
  assert.equal((await run({ action: "next" })).status, "idle");
  await assert.rejects(
    run({ action: "navigate", url: "https://example.com" }),
    /网页操作/,
  );
  response({
    statusCode: 429,
    responseHeaders: [{ name: "Retry-After", value: "60" }],
  });
  await assert.rejects(run({ action: "search", query: "abc" }), /已限流/);
  await assert.rejects(run({ action: "favorite" }), /已限流/);
});

const html = `<!doctype html><meta charset="utf-8">
<style>[data-webcatalog-wcid]{height:400px}body{margin:0}</style>
<div data-webcatalog-wcid="1"><button class="menu-favorite"></button>
<button class="circle-favorite-menu-button">▽</button><div>2日目 東「ア」16ab</div><div>测试</div></div>
<div data-webcatalog-wcid="2"><div>2日目 西「え」17b</div><div>社团二</div></div>
<div data-webcatalog-wcid="3"><div>2日目 西「え」18a</div><div>社团三</div></div>
<div hidden class="menu-favorite-card-root">
 <i class="favorite-color-icon text-favorite3">♥</i>
 <i hidden class="favorite-color-icon text-favorite18">♥</i>
 <textarea></textarea><button id="more">18色</button><button id="done">閉じる</button>
</div>
<script>
 const panel=document.querySelector(".menu-favorite-card-root");
 const heart=document.querySelector(".menu-favorite");
 const memo=document.querySelector("textarea");
 const data=JSON.parse(localStorage.fav||'{"color":3,"note":"备注"}');
 function draw(){
   heart.className="menu-favorite "+(data.color?"text-favorite"+data.color:"text-neutralBase");
   memo.hidden=!data.color;
   memo.value=data.note;
 }
 function update(){
  if(!localStorage.reject)localStorage.fav=JSON.stringify(data);
  localStorage.writes=Number(localStorage.writes||0)+1;
  draw();
 }
 draw();
 document.querySelector(".circle-favorite-menu-button").onclick=()=>panel.hidden=false;
 document.querySelector("#done").onclick=()=>panel.hidden=true;
 document.querySelector("#more").onclick=()=>document.querySelectorAll("i").forEach(i=>i.hidden=false);
 memo.onblur=()=>{localStorage.memoWrites=Number(localStorage.memoWrites||0)+1;data.note=memo.value;update()};
 document.querySelectorAll("i").forEach((icon,i)=>icon.onclick=async()=>{
   const color=[3,18][i];
   data.color=data.color===color?0:color;
   if(!data.color)data.note="";
   if(data.color){
     draw();
     fetch("/telemetry",{method:"POST"});
     await fetch("/favorite/color",{method:"POST"});
     if(localStorage.concurrent)data.note="other edit";
   }
   update();
 });
</script>`;

test("MV3 reader scrolls only on next and verifies edits on a fresh simulated page", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium)
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, headless: true });
        break;
      } catch {}
    }
  if (!browser) return t.skip("Chrome / Chromium unavailable");
  t.after(() => browser.close());
  const context = await browser.newContext({
    offline: true,
    viewport: { width: 800, height: 400 },
  });
  await context.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  );
  await context.route("**/favorite/color", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 850));
    await route.fulfill({ json: { ok: true } });
  });
  const { run, created, tabs } = worker(context);
  const search = { action: "search", query: "测试 + &", day: 2 };
  const frame = await run(search);
  assert.equal(frame.status, "ready");
  assert.equal(frame.rows[0].name, "测试");
  assert.equal(frame.rows[0].favoriteColor, 3);
  const url = new URL(frame.url);
  assert.equal(url.searchParams.get("keyword"), search.query);
  assert.equal(url.searchParams.get("day"), "2");
  assert.equal(url.searchParams.get("view"), "web");
  assert.equal(url.searchParams.get("sort"), "2");
  assert.equal((await run(search)).url, frame.url);
  assert.equal(created.length, 1);
  const watched = await run({
    action: "watch",
    known: { 1: frame.rows[0].revision },
  });
  assert.equal(watched.rows.length, 0);
  assert.deepEqual([...watched.visibleIds], ["1"]);
  const next = await run({ action: "next" });
  assert.ok(next.visibleIds.includes("2"));
  assert.ok(!next.atStart);
  const patch = (data) =>
    run({ action: "favorite", name: "测试", space: "ア16", day: 2, ...data });
  const list = tabs.get(1);
  const edit = {
    action: "favorite",
    name: "测试",
    space: "ア16",
    day: 2,
    color: 18,
  };
  const first = run({ action: "watch" });
  let connected = true;
  const queued = run(edit, () => {
    if (!connected) throw Error("disconnected");
  });
  connected = false;
  await first;
  await assert.rejects(queued, /disconnected/);
  assert.equal(created.length, 1);
  // Disconnect after lookup starts but before editor dispatch.
  let checks = 0;
  await assert.rejects(
    run(edit, () => {
      if (++checks === 3) throw Error("disconnected");
    }),
    /disconnected/,
  );
  assert.equal(created.length, 2);
  assert.equal(tabs.size, 1);
  assert.equal((await patch({ inspect: true })).circleNote, "备注");
  await assert.rejects(patch({ webId: "2", color: 19 }), /收藏色/);
  await assert.rejects(
    patch({ space: "ア16b", marked: false }),
    /未在官网确认/,
  );
  assert.equal((await patch({ color: 3 })).color, 3);
  assert.equal(await list.evaluate(() => +localStorage.writes || 0), 0);
  const updated = await patch({ color: 18, circleNote: "新的\r\n备注" });
  assert.equal(updated.color, 18);
  assert.equal(updated.circleNote, "新的\n备注");
  assert.equal(await list.evaluate(() => +localStorage.writes), 2);
  await list.evaluate(() => (localStorage.concurrent = "1"));
  await assert.rejects(patch({ color: 3, circleNote: "do not overwrite" }), /官网备注/);
  assert.equal(await list.evaluate(() => JSON.parse(localStorage.fav).note), "other edit");
  await list.evaluate(() => {
    delete localStorage.concurrent;
    localStorage.reject = "1";
  });
  await assert.rejects(patch({ color: 18, circleNote: "do not save" }), /收藏色/);
  assert.equal(await list.evaluate(() => +localStorage.memoWrites), 1);
  assert.equal(await list.evaluate(() => +localStorage.writes), 4);
  await assert.rejects(patch({ marked: false }), /回读/);
  assert.equal(tabs.size, 1);
  assert.equal(list.url(), frame.url);
});

test("both readers collect favorite CSV and social data in a temporary tab without changing the prior list", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium)
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, headless: true });
        break;
      } catch {}
    }
  if (!browser) return t.skip("No browser");
  t.after(() => browser.close());
  const csv =
    "Header,ComicMarketCD-ROMCatalog,ComicMarket109,UTF-8,Web 1.109.1";
  const favorites = `<!doctype html><title>C109</title>
 <button onclick="document.getElementById('link').hidden=false">オプション</button>
 <button id="link" hidden onclick="document.getElementById('data').hidden=false">外部連携</button>
 <button id="data" hidden onclick="document.getElementById('save').hidden=false">CSVインポート・エクスポート</button>
 <button id="save" hidden>CSVを保存</button>
 <div data-webcatalog-wcid="1"><div>2日目 東「ア」16ab</div><div>测试</div>
 <a href="https://x.com/test">X</a><a href="https://test.booth.pm">BOOTH</a>
 <a href="https://x.com/test/status/4">お品書き</a>
 </div>
 <script>
 document.getElementById('save').onclick=async()=>{
 await (await fetch("/api/v3/Circle/Detail/109/1")).json();
 const a=document.createElement("a");
 a.download="export.csv";
 a.href=URL.createObjectURL(new Blob([${JSON.stringify(csv)}],{type:"text/csv"}));
 document.body.append(a);a.click();
 };
 </script>`;
  for (const extension of [true, false]) {
    const context = await browser.newContext({ offline: true });
    await context.route("**/*", (route) =>
      route.request().url().includes("/api/v3/Circle/Detail/")
        ? route.fulfill({
            json: {
              circles: [
                {
                  updateId: 101,
                  wcid: 1,
                  snsExternalSites: [{ url: "https://x.com/test" }],
                  bookStoreExternalSites: [{ url: "https://test.booth.pm" }],
                  publicEmail: "ignored",
                },
              ],
            },
          })
        : route.fulfill({
            contentType: "text/html; charset=utf-8",
            body: route.request().url().includes("favorites")
              ? favorites
              : html,
          }),
    );
    const { run } = extension
      ? worker(context)
      : createWebCatalog(async () => context);
    const filtered = await run({
      action: "search", day: 2, query: "测试",
      directoryFilters: { area: "s12", block: "a", sort: "0" },
    });
    const params = new URL(filtered.url).searchParams;
    assert.equal(params.get("area"), "s12");
    assert.equal(params.get("block"), "ａ");
    assert.equal(params.get("sort"), "0");
    const start = await run({ action: "search", day: 2, query: "测试" });
    const result = await run({ action: "refreshFavorites" });
    assert.equal(result.status, "ready");
    assert.equal(result.csv, csv);
    assert.deepEqual(JSON.parse(JSON.stringify(result.profiles)), [
      {
        updateId: "101",
        webId: "1",
        links: ["https://x.com/test", "https://test.booth.pm/"],
      },
    ]);
    assert.equal(result.rows[0].menuUrl, "https://x.com/test/status/4");
    assert.deepEqual(Array.from(result.rows[0].socialUrls), [
      "https://x.com/test",
      "https://test.booth.pm/",
    ]);
    assert.equal(context.pages().length, 1);
    assert.equal(context.pages()[0].url(), start.url);
    const map = await run({
      action: "mapCuts",
      day: 2,
      spaces: ["ア16"],
      block: "ア",
    });
    assert.equal(map.rows[0].space, "ア16ab");
    assert.equal(context.pages().length, extension ? 2 : 1);
    assert.equal(context.pages()[0].url(), start.url);
    const chat = { action: "search", query: "assistant", day: 1, chat: true };
    const answer = await run(chat);
    assert.equal(new URL(answer.url).searchParams.get("keyword"), chat.query);
    assert.equal((await run({ ...chat, action: "watch" })).url, answer.url);
    assert.equal((await run({ action: "watch" })).url, start.url);
    assert.equal(context.pages()[0].url(), start.url);
    await context.close();
  }
});

test("map tiles reuse a loaded official tab without navigating it or bypassing limits", async () => {
  const { run, tabs, created } = worker();
  const rows = [{ space: "L19a", day: 3, images: ["first"] }];
  const reads = [];
  let status = "ready";
  tabs.set(7, {
    url: () => origin + "/map",
    async evaluate(func, target) {
      reads.push([func.name, target.day, ...target.spaces]);
      return { status, rows, retryAfter: "123" };
    },
  });
  const input = {
    action: "mapCuts",
    tiles: true,
    day: 3,
    spaces: ["L19a", "L19b"],
  };
  assert.deepEqual((await run(input)).rows, rows);
  assert.deepEqual(reads, [["mapTiles", 3, "L19"]]);
  status = "limited";
  await assert.rejects(run(input), /已限流.*123 秒/);
  await assert.rejects(run(input), /已限流.*123 秒/);
  assert.equal(reads.length, 2);
  assert.equal(created.length, 0);
  assert.equal(tabs.size, 1);
});

test("map filter preserves printed block case and skips adjacent blocks", () => {
  const target = mapRequest({
    day: 1,
    block: "a",
    spaces: ["a01a", "a01b", "A01", "a０２", "ケ02"],
  });
  assert.deepEqual(target.spaces, ["a01", "a02"]);
  assert.equal(new URL(target.url).searchParams.get("block"), "ａ");
  for (const [block, printed] of [
    ["L", "Ｌ"],
    ["M", "Ｍ"],
    ["m", "ｍ"],
  ]) {
    const target = mapRequest({ day: 3, block, spaces: [block + "19a"] });
    assert.deepEqual(target.spaces, [block + "19"]);
    assert.equal(new URL(target.url).searchParams.get("block"), printed);
  }
  assert.equal(mapRequest({ day: 4, spaces: ["a01"] }), null);
  assert.equal(mapRequest({ day: 1, spaces: ["1111"] }), null);
});

test("missing tiles fall back once, while named searches and repairs skip the tile reader", async () => {
  const { run, tabs, created } = worker({
    async newPage() {
      let url;
      return {
        goto(value) {
          url = value;
        },
        url: () => url,
        async close() {},
        async evaluate(func) {
          if (func.name === "catalogPanel")
            return { status: "ready", targetIds: [] };
          assert.equal(func.name, "readCards");
          return { cards: [], total: 0 };
        },
      };
    },
  });
  let attempts = 0;
  tabs.set(7, {
    url: () => origin + "/circle/list",
    async evaluate() {
      attempts++;
      return null;
    },
  });
  const input = { action: "mapCuts", tiles: true, day: 3, spaces: ["M32"] };
  for (const params of [{}, { force: true }, { query: "test" }]) {
    assert.equal((await run({ ...input, ...params })).status, "ready");
  }
  assert.equal(attempts, 1);
  assert.equal(created.length, 1);
  assert.equal(new URL(tabs.get(1).url()).searchParams.get("keyword"), "test");
  assert.deepEqual([...tabs.keys()], [7, 1]);
  const repair = { ...input, force: true };
  const reordered = new URL(tabs.get(1).url());
  reordered.searchParams.sort();
  await tabs.get(1).goto(reordered.href);
  assert.equal((await run({ ...input, query: "test" })).status, "ready");
  assert.equal(tabs.get(1).url(), reordered.href);
  assert.equal(
    (await run({ ...repair, spaces: ["ス26"], day: 1 })).status,
    "ready",
  );
  assert.equal(new URL(tabs.get(1).url()).searchParams.get("block"), "ス");
  assert.equal(created.length, 1);
  await tabs.get(1).goto(origin + "/user/favorites");
  assert.equal((await run(repair)).status, "paused");
  assert.equal(tabs.get(1).url(), origin + "/user/favorites");
  tabs.delete(1);
  assert.equal((await run(repair)).status, "paused");
  assert.equal((await run({ ...input, tiles: false })).status, "paused");
  assert.equal(created.length, 1);
  assert.equal((await run({ ...repair, retry: true })).status, "ready");
  assert.equal(created.length, 2);
});

test("cold map readers use the block filter, follow a page boundary and wake just the requested cuts", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium)
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, headless: true });
        break;
      } catch {}
    }
  if (!browser) return t.skip("No browser");
  t.after(() => browser.close());
  const card = (
    id,
    space,
    day = 1,
    images = 1,
  ) => `<div data-webcatalog-wcid="${id}" style="height:240px">
<button class="menu-favorite text-neutralBase">♡</button>
${Array.from({ length: images }, (_, i) => `<img class="circle-image native-cut-image" width=96 height=120 loading=lazy src="/Spa/${i ? "BigImage" : "CachedImage"}/${id}/${i}">`).join("")}
<div class="circle-placement">${day}日目 東「ケ」${space}</div><div class="circle-name">Circle ${id}</div></div>`;
  const head =
    Array.from({ length: 99 }, (_, i) =>
      card(
        i + 1,
        String(Math.floor(i / 2) + 1).padStart(2, "0") + (i % 2 ? "b" : "a"),
        1,
        0,
      ),
    ).join("") + card(100, "54a");
  const tail =
    card(101, "54b") +
    card(102, "55ab") +
    card(103, "55ab", 2) +
    card(104, "56a") +
    card(105, "57ab");
  const body = `<!DOCTYPE html><meta charset=utf-8><title>C109</title>${head}
<script>window.addEventListener("scroll",()=>{
  document.body.insertAdjacentHTML("beforeend",${JSON.stringify(tail)});
  // The website can mount the second cut after the card itself.
  setTimeout(() => document.querySelector('[data-webcatalog-wcid="102"]').insertAdjacentHTML("beforeend",
    '<img class="native-cut-image" width=96 height=120 loading=lazy src="/Spa/BigImage/102/1">'),150);
},{once:true})</script>`;
  for (const extension of [false, true]) {
    const context = await browser.newContext({
      offline: true,
      viewport: { width: 800, height: 400 },
    });
    let visits = 0;
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/circle/list") {
        visits++;
        assert.equal(url.searchParams.get("day"), "1");
        assert.equal(url.searchParams.get("view"), "web");
        assert.equal(url.searchParams.get("sort"), "1");
        assert.equal(url.searchParams.get("block"), "ケ");
        return route.fulfill({
          contentType: "text/html",
          body: visits !== 2 ? body : '<input type="password">',
        });
      }
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="84"><rect width="64" height="84" fill="blue"/></svg>',
      });
    });
    const { run } = extension
      ? worker(context)
      : createWebCatalog(
          async ({ headless }) => {
            assert.equal(headless, true);
            return context;
          },
          Date.now,
          new URL("./fixtures/unused-map-state.json", import.meta.url),
        );
    const query = {
      action: "mapCuts",
      day: 1,
      block: "ケ",
      spaces: ["ケ54", "ケ55"],
    };
    const frame = await run(query);
    assert.equal(frame.status, "ready");
    assert.deepEqual(
      Array.from(frame.rows, (r) => [
        r.space,
        r.name,
        r.favoriteColor,
        r.images.length,
      ]),
      [
        ["ケ54a", "Circle 100", 0, 1],
        ["ケ54b", "Circle 101", 0, 1],
        ["ケ55ab", "Circle 102", 0, 2],
      ],
    );
    assert.equal(context.pages().length, 1);
    if (extension) {
      const neighbor = await run({ ...query, spaces: ["ケ56"] });
      assert.equal(neighbor.rows[0].space, "ケ56a");
      assert.equal(visits, 1);
      await context.pages()[0].reload();
    } else {
      const neighbor = await run({ ...query, spaces: ["ケ56"] });
      assert.deepEqual(
        neighbor.rows.map((row) => row.space),
        ["ケ56a"],
      );
      assert.equal(visits, 1);
      assert.equal((await run({ action: "watch" })).status, "idle");
      assert.equal(context.pages().length, 1);
      // A cut missing in a loaded panel must not trap that desk in a stale page.
      const missing = await run({ ...query, spaces: ["ケ01"] });
      assert.equal(missing.rows[0].images.length, 0);
      assert.equal(context.pages().length, 0);
    }
    assert.equal((await run(query)).status, "login");
    assert.equal((await run(query)).status, "login");
    assert.equal(visits, 2);
    assert.equal((await run({ ...query, force: true })).status, "ready");
    assert.equal(visits, 3);
    assert.equal(context.pages().length, 1);
    if (!extension) {
      // An ab desk with only the first image must not pin a stale warm tab.
      const partial = await run({ ...query, spaces: ["ケ57"] });
      assert.equal(partial.rows[0].images.length, 1);
      assert.equal(context.pages().length, 0);
    }
    await context.close();
  }
});

test("explicit extension profile survives viewport refresh", async () => {
  const calls = [];
  const { run } = worker({
    async newPage() {
      let url;
      return {
        url: () => url,
        goto: async (u) => {
          url = u;
          calls.push(u);
        },
        close: async () => {},
        evaluate: async () => ({ status: "ready", cards: [] }),
      };
    },
  });
  const base = { action: "mapCuts", day: 1, block: "ケ", spaces: ["ケ54"] };
  const results = await Promise.all([
    run(base),
    run({ ...base, profileId: "941" }),
    run(base),
  ]);

  assert.equal(results[1].status, "ready");
  assert.ok(calls.some(url => url.endsWith("/circle/941")));
});

test("detail links can load while the reusable viewport is busy", async () => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const { run, created, tabs } = worker({
    async newPage() {
      let url;
      return {
        url: () => url,
        goto: (next) => { url = next; },
        async close() {},
        async evaluate(fn, target) {
          if (fn.name === "readCards") return { cards: [], total: 0 };
          assert.equal(fn.name, "catalogPanel");
          if (target.profileId) return { status: "ready", rows: [{ webId: target.profileId }] };
          entered.resolve();
          await release.promise;
          return { status: "ready", targetIds: [] };
        },
      };
    },
  });
  const base = { action: "mapCuts", day: 1, block: "ケ", spaces: ["ケ54"] };
  const viewport = run(base);
  await entered.promise;
  let result;
  const detail = run({ ...base, profileId: "941" }).then((r) => { result = r; });
  try {
    await new Promise(setImmediate);
    assert.equal(result?.rows[0].webId, "941");
    assert.equal(created[1], origin + "/circle/941");
    assert.deepEqual([...tabs.keys()], [1]);
    assert.equal(tabs.get(1).url(), created[0]);
  } finally {
    release.resolve();
    await Promise.all([viewport, detail]);
  }
  await run(base);
  assert.equal(created.length, 2);
  assert.equal(tabs.get(1).url(), created[0]);
});

test("queued detail reads honor grants, user tab takeover and shared cooldown", async () => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const { run, created, tabs, response } = worker({
    async newPage() {
      let url;
      return {
        url: () => url,
        goto: (next) => { url = next; },
        async close() {},
        async evaluate() {
          entered.resolve();
          await release.promise;
          return { status: "ready", rows: [] };
        },
      };
    },
  });
  const input = { action: "mapCuts", day: 1, spaces: ["ケ54"], profileId: "941" };
  const first = run(input);
  await entered.promise;
  let revoked = false;
  const next = run({ ...input, profileId: "942" }, () => {
    if (revoked) throw Error("disconnected");
  });
  await new Promise(setImmediate);
  assert.equal(created.length, 1);
  revoked = true;
  tabs.get(1).active = true;
  release.resolve();
  await Promise.all([first, assert.rejects(next, /disconnected/)]);
  assert.deepEqual([...tabs.keys()], [1]);
  response({ statusCode: 429 });
  await assert.rejects(run(input), /已限流/);
  assert.equal(created.length, 1);
});

test("disconnect during a detail navigation only closes the original destination", async () => {
  for (const moved of [false, true]) {
    const { run, tabs } = worker({
      async newPage() {
        let url;
        return {
          url: () => url,
          goto(next) {
            url = next;
            this.pendingUrl = moved ? origin + "/circle/123" : next;
          },
          async close() {},
        };
      },
    });
    await assert.rejects(
      run(
        { action: "mapCuts", day: 1, spaces: ["ケ54"], profileId: "941" },
        () => {
          if (tabs.size) throw Error("disconnected");
        },
      ),
      /disconnected/,
    );
    assert.equal(tabs.size, Number(moved));
  }
});

test("extension rejects a readback for a different identity or mark, even without a known webId", async () => {
  const expected = { webId: "1", marked: true, color: 18, circleNote: "x" };
  for (const mismatch of [
    { webId: "2" },
    { marked: false },
    { marked: undefined },
  ]) {
    const calls = [];
    const { run, tabs } = worker({
      async newPage() {
        let url;
        return {
          goto: async (next) => {
            url = next;
          },
          url: () => url,
          close: async () => {},
          async evaluate(fn, arg) {
            if (fn.name !== "editor")
              return [{ webId: "1", text: "2日目 東「ア」16ab\n测试" }];
            calls.push(arg.patch);
            return arg.patch.inspect
              ? { value: { ...expected, ...mismatch } }
              : { value: expected, changed: true };
          },
        };
      },
    });
    await assert.rejects(
      run({
        action: "favorite",
        name: "测试",
        space: "ア16",
        day: 2,
        color: 18,
      }),
      /回读/,
    );
    assert.equal(calls.length, 2);
    assert.equal(calls[1].webId, "1");
    assert.equal(calls[1].inspect, true);
    assert.equal(tabs.size, 0);
  }
});

test("extension and desktop read links and verify placement before a stalled image finishes", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium) return t.skip();
  const browser = await chromium.launch().catch(() => null);
  if (!browser) return t.skip();
  t.after(() => browser.close());
  for (const extension of [true, false]) {
    const context = await browser.newContext({ offline: true });
    const entered = Promise.withResolvers();
    const release = Promise.withResolvers();
    await context.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/Spa/")) {
        entered.resolve();
        await release.promise;
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="256"><rect width="180" height="256" fill="blue"/></svg>',
        });
      }
      const placement = "1日目(火)東1ケ54a";
      const body = url.pathname === "/circle/941"
        ? '<div class="circle-base-information">' + placement + '<a href="https://x.com/example">X</a></div>'
        : '<div data-webcatalog-wcid="941"><div class="circle-placement">' + placement +
          '</div><div class="circle-name">Example</div><img class="native-cut-image" loading="lazy" src="/Spa/CachedImage/941"></div>';
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<title>C109</title>' + body });
    });
    const { run } = extension
      ? worker(context)
      : createWebCatalog(async () => context, Date.now, new URL("./fixtures/unused-map-state.json", import.meta.url));
    const base = { action: "mapCuts", day: 1, spaces: ["ケ54"] };
    const art = run({ ...base, detailCut: true, force: true });
    const timeout = setTimeout(release.resolve, 5000);
    try {
      await Promise.race([entered.promise, art.then(() => { throw Error("Missing artwork request"); })]);
      const identity = await run({ ...base, detailCut: true, lookup: true });
      assert.equal(identity.rows[0].webId, "941");
      assert.equal(identity.rows[0].images.length, 0);
      const links = await run({ ...base, profileId: "941" });
      assert.equal(links.rows[0].socialUrls[0], "https://x.com/example");
      assert.equal(context.pages().length, 1, "only the pending artwork tab should remain");
    } finally {
      clearTimeout(timeout);
      release.resolve();
    }
    const result = await art;
    assert.match(result.rows[0].images[0], /^data:image\/jpeg/);
    assert.equal(context.pages().length, 0);
    await context.close();
  }
});
