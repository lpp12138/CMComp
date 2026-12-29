import test from "node:test";
import { runInNewContext } from "node:vm";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import {
  createWebCatalog,
  directoryPaint,
  mapRequest,
  catalogPanel,
  parseCard,
  readCards,
} from "../agent/webcatalog.mjs";

const sample = {
  webId: "24025658",
  text: "3日目 東「ア」16ab\nMochiPeach",
  images: ["left", "right"],
};
test("WebCatalog card parser keeps case and double spaces, excludes PR cards", () => {
  assert.deepEqual(parseCard(sample), {
    webId: "24025658",
    day: 3,
    space: "ア16ab",
    name: "MochiPeach",
    images: ["left", "right"],
  });
  assert.equal(
    parseCard({ ...sample, text: "１日目 西「ａ」７Ｂ\n猫" }).space,
    "a07b",
  );
  assert.equal(
    parseCard({ ...sample, text: "サークルPR・タップで拡大\nMochiPeach" }),
    undefined,
  );
});

function fixture(status = 200, file, retryAfter = "120") {
  const visits = [],
    focused = [];
  let url = "about:blank",
    time = 1000,
    blank = false;
  const page = {
    url: () => url,
    async goto(href) {
      visits.push(href);
      url = href;
      return {
        status: () => status,
        headers: () => ({ "retry-after": retryAfter }),
        ok: () => status === 200,
      };
    },
    async bringToFront() {
      focused.push(url);
    },
    async evaluate(fn) {
      if (fn !== readCards) return true;
      return blank ? { total: 0, cards: [] } : { total: 1, cards: [sample] };
    },
    locator: () => ({ first: () => ({ async waitFor() {} }) }),
    async waitForLoadState() {},
  };
  const context = { pages: () => [page], once() {}, async close() {} };
  return {
    ...createWebCatalog(
      async () => context,
      () => time,
      file,
    ),
    visits,
    focused,
    setBlank: (value) => (blank = value),
    advance: (ms) => (time += ms),
    recover: () => (status = 200),
  };
}

test("search encodes keywords; reading or reopening same result makes no new request", async () => {
  const { run, visits, advance } = fixture();
  const request = { action: "search", query: "好き & +" };
  const first = await run(request);
  assert.equal(first.rows[0].name, "MochiPeach");
  assert.equal(new URL(first.url).searchParams.get("keyword"), request.query);
  assert.equal((await run({ action: "read" })).rows.length, 1);
  await run({ action: "open" });
  await run(request);

  assert.equal(visits.length, 1);

  await run({ ...request, query: "new" });
  assert.equal(visits.length, 2);
});

test("rate limits honor Retry-After and cancelled searches do not navigate", async () => {
  const { run, visits, advance } = fixture(429);
  await assert.rejects(run({ action: "open" }), /限流/);
  advance(90000);
  const request = { action: "search", query: "次" };
  await assert.rejects(run(request), /30 秒/);
  advance(30000);
  await assert.rejects(run(request, AbortSignal.abort()), {
    name: "AbortError",
  });
  assert.equal(visits.length, 1);
});

test("first read opens the site; later reads neither steal focus nor navigate", async () => {
  const { run, visits, focused } = fixture();
  await run({ action: "read" });
  await run({ action: "read" });
  assert.deepEqual(visits, ["https://webcatalog.circle.ms/"]);
  assert.deepEqual(focused, visits);
});

test("watch stays passive and resume restores the last list without an artificial cooldown", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "cmcomp-catalog-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "state.json");
  const a = fixture(200, file);
  for (const action of ["watch", "next"])
    assert.equal((await a.run({ action })).status, "idle");
  assert.equal(a.visits.length, 0);
  const first = await a.run({ action: "resume" });
  assert.equal(first.url, "https://webcatalog.circle.ms/circle/list");
  assert.equal(first.status, "ready");

  const search = await a.run({ action: "search", query: "MochiPeach" });
  const saved = await readFile(file, "utf8");
  assert.equal(JSON.parse(saved).last, search.url);
  await a.run({ action: "watch" });
  assert.deepEqual(a.focused, []);
  assert.equal(a.visits.length, 2);
  await a.close();
  const b = fixture(200, file);

  await b.run({ action: "resume" });
  assert.deepEqual(b.visits, [search.url]);
});

test("only next scrolls the inner viewport, exports loaded PR, skips unchanged canvas work and stops at the end", async () => {
  let draws = 0;
  let canvas;
  let failEncode = false;
  const waits = [];
  let onWait;
  let loading = false;
  const photo = (currentSrc) => ({
    currentSrc,
    complete: true,
    naturalWidth: 100,
    naturalHeight: 150,
    clientWidth: 100,
    clientHeight: 150,
  });
  const pr = [
    photo("https://images.example/first"),
    photo("data:image/png;base64,bQ=="),
  ];
  const list = {
    scrollTop: 0,
    clientHeight: 100,
    scrollHeight: 240,
    getBoundingClientRect: () => ({
      top: 80,
      bottom: 180,
      left: 0,
      right: 400,
    }),
    scrollBy({ top }) {
      this.scrollTop = Math.min(
        this.scrollTop + top,
        this.scrollHeight - this.clientHeight,
      );
    },
    querySelectorAll(selector) {
      if (selector.includes("progressbar") && loading)
        return [{ getClientRects: () => [{}] }];
      return selector.includes("e1_") ? [{ querySelectorAll: () => pr }] : [];
    },
  };
  const cards = [1, 2, 3].map((id, i) => ({
    parentElement: list,
    getAttribute: () => String(id),
    getBoundingClientRect() {
      const top = 80 + i * 100 - list.scrollTop;
      return {
        top,
        bottom: top + 90,
        left: 0,
        right: 100,
        width: 100,
        height: 90,
      };
    },
    innerText: sample.text,
    querySelectorAll: () => [
      photo("https://webcatalog.circle.ms/Spa/CachedImage/" + id),
    ],
  }));
  const scope = {
    URL,
    innerHeight: 800,
    innerWidth: 600,
    location: { origin: "https://webcatalog.circle.ms" },
    getComputedStyle: () => ({ overflowY: "auto" }),
    CSS: { escape: (s) => s },
    document: {
      scrollingElement: {},
      querySelector: () => cards[0],
      querySelectorAll: () => cards,
      createElement() {
        canvas = {
          getContext: () => ({
            drawImage() {
              draws++;
            },
          }),
          toDataURL() {
            if (failEncode) throw Error("image unavailable");
            return "jpeg";
          },
        };
        return canvas;
      },
    },
  };
  const page = {
    url: () => "https://webcatalog.circle.ms/circle/list",
    locator: () => ({ first: () => ({ async waitFor() {} }) }),
    async waitForLoadState() {},
    async waitForTimeout(ms) {
      waits.push(ms);
      onWait?.();
    },
    async evaluate(fn, arg) {
      if (fn !== readCards) return true;
      return structuredClone(
        runInNewContext("(" + fn.toString() + ")(arg)", { ...scope, arg }),
      );
    },
  };
  let now = 1000;
  const catalog = createWebCatalog(
    async () => ({
      pages: () => [page],
      once() {},
    }),
    () => now,
  );
  const first = await catalog.run({ action: "resume" });
  assert.deepEqual([canvas.width, canvas.height], [0, 0]);
  assert.deepEqual(first.visibleIds, ["1"]);
  assert.deepEqual(first.rows[0].pr, ["https://images.example/first"]);
  assert.equal(first.more, true);
  const known = { 1: first.rows[0].revision };
  assert.equal((await catalog.run({ action: "watch", known })).rows.length, 0);
  assert.equal(draws, 1);
  assert.equal(list.scrollTop, 0);
  pr.push(photo("https://images.example/next"));
  failEncode = true;
  const change = await catalog.run({ action: "watch", known });
  failEncode = false;
  assert.equal(draws, 2);
  assert.deepEqual([canvas.width, canvas.height], [0, 0]);
  assert.equal(change.rows[0].pr.length, 2);
  known["1"] = change.rows[0].revision;
  const recovered = await catalog.run({ action: "watch", known });
  assert.deepEqual(recovered.rows[0].images, ["jpeg"]);
  assert.notEqual(recovered.rows[0].revision, known["1"]);
  known["1"] = recovered.rows[0].revision;
  const next = await catalog.run({ action: "next", known });
  assert.deepEqual(waits, [], "ready cards require no fixed delay");
  assert.equal(list.scrollTop, 80);
  assert.deepEqual(next.visibleIds, ["1", "2"]);
  assert.deepEqual(
    next.rows.map((row) => row.webId),
    ["2"],
  );
  known["2"] = next.rows[0].revision;

  const last = await catalog.run({ action: "next", known });
  assert.equal(last.more, false);
  assert.equal(
    waits.reduce((a, b) => a + b, 0),
    450,
    "bottom wait is bounded",
  );
  known["3"] = last.rows[0].revision;
  const end = await catalog.run({ action: "next", known });
  assert.equal(end.more, false);
  assert.deepEqual(end.rows, []);
  loading = true;
  assert.equal(
    (await catalog.run({ action: "watch", known })).more,
    true,
    "the site's visible loading indicator keeps the list open",
  );
  waits.length = 0;
  onWait = () => {
    loading = false;
    list.scrollHeight = 400;
  };

  const appended = await catalog.run({ action: "next", known });
  assert.equal(appended.more, true);
  assert.deepEqual(waits, [20], "newly appended rows release the probe early");
  assert.equal(list.scrollTop, 140, "polling never scrolls again");
});

test("empty keyword searches the default list", async () => {
  const { run, visits } = fixture();
  await run({ action: "search", query: "" });
  assert.deepEqual(visits, ["https://webcatalog.circle.ms/circle/list"]);
});

test("date filters navigate to the selected WebCatalog day, not cached records", async () => {
  const { run, visits } = fixture();
  await run({ action: "search", query: "MochiPeach", day: 3 });
  assert.equal(
    visits[0],
    "https://webcatalog.circle.ms/circle/list?keyword=MochiPeach&day=3&view=web&sort=2",
  );
});

// Login state here consists solely of synthetic rendered controls. The opener
// asserts that no two browser contexts hold the same profile simultaneously.
function loginFixture(t, { persist = true, initial = false } = {}) {
  const launches = [],
    visits = [];
  let signed = initial,
    live;
  const catalog = createWebCatalog(
    async ({ headless, profile }) => {
      assert.equal(profile, "webcatalog");
      assert.ok(!live);
      let url = "about:blank",
        closed;
      const page = {
        ready: signed,
        url: () => url,
        async goto(href) {
          visits.push(href);
          url = href;
          return { status: () => 200, ok: () => true };
        },
        async bringToFront() {},
        async waitForLoadState() {},
        locator: () => ({ first: () => ({ async waitFor() {} }) }),
        async evaluate(fn) {
          if (fn === readCards)
            return this.ready
              ? { total: 1, cards: [sample] }
              : { total: 0, login: true, cards: [] };
          const visible = [{ getClientRects: () => [{}] }];
          return runInNewContext("(" + fn.toString() + ")()", {
            location: new URL(url),
            getComputedStyle: () => ({ visibility: "visible" }),
            document: {
              visibilityState: "visible",
              querySelectorAll: (selector) => {
                if (selector.includes("password"))
                  return !this.ready && !this.loading ? visible : [];
                if (this.ready && url.endsWith("/"))
                  return selector.includes("/circle/list") ? visible : [];
                return this.ready && selector.includes("menu-favorite")
                  ? visible
                  : [];
              },
            },
          });
        },
      };
      live = {
        headless,
        page,
        closed: false,
        pages: () => [page],
        once(_, fn) {
          closed = fn;
        },
        async close() {
          if (!headless && persist) signed = page.ready;
          this.closed = true;
          live = null;
          closed();
        },
      };
      launches.push(live);
      return live;
    },
    Date.now,
    null,
    10,
  );
  t.after(() => catalog.close());
  return { run: catalog.run, launches, visits };
}
async function waitForRestore(launches, count) {
  const end = Date.now() + 2000;
  while (launches.length < count && Date.now() < end)
    await new Promise((r) => setTimeout(r, 10));
  assert.equal(launches.length, count);
}

test("background search opens login only when necessary and resumes the requested list without UI polling", async (t) => {
  const { run, launches, visits } = loginFixture(t);
  const search = { action: "search", query: "Mochi", day: 3 };
  assert.equal((await run(search)).status, "login");
  assert.deepEqual(
    launches.map((b) => b.headless),
    [true, false],
  );
  assert.ok(launches[0].closed);
  const page = launches[1].page;
  page.loading = true;
  await new Promise((r) => setTimeout(r, 35));
  assert.ok(
    !launches[1].closed,
    "a transient blank page is not a successful login",
  );
  assert.equal((await run({ action: "watch" })).status, "login");
  page.ready = true;
  await waitForRestore(launches, 3);
  assert.ok(launches[1].closed);
  assert.equal(launches[2].headless, true);
  assert.equal(visits[2], visits[0]);
  assert.equal(new URL(visits[2]).searchParams.get("keyword"), search.query);
  assert.equal((await run({ action: "watch" })).status, "ready");
});

test("manual login at the home page auto-closes on the list link, a later manual visit stays open", async (t) => {
  const { run, launches, visits } = loginFixture(t);
  await run({ action: "open" });
  assert.equal(visits[0], "https://webcatalog.circle.ms/");
  launches[0].page.ready = true;
  await waitForRestore(launches, 2);
  assert.deepEqual(
    launches.map((b) => b.headless),
    [false, true],
  );
  assert.equal(visits[1], "https://webcatalog.circle.ms/circle/list");
  await run({ action: "open" });
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(launches.length, 3);
  assert.equal(launches[2].headless, false);
  assert.equal(launches[2].closed, false);
});

test("a nonpersistent session cannot open a loop of login windows", async (t) => {
  const { run, launches } = loginFixture(t, { persist: false });
  await run({ action: "resume" });
  launches[1].page.ready = true;
  await waitForRestore(launches, 3);
  for (let i = 0; i < 3; i++) {
    const result = await run({ action: "watch" });
    assert.equal(result.status, "login");
    assert.match(result.message, /保持窗口/);
  }
  assert.deepEqual(
    launches.map((b) => b.headless),
    [true, false, true],
  );
});

test("profile reader matches only the current official placement and skips PR links", async () => {
  const target = mapRequest({ day: 1, spaces: ["イ29"], profileId: "456" });
  assert.equal(target.url, "https://webcatalog.circle.ms/circle/456");
  const base = {
    querySelector: (selector) =>
      selector === ".circle-name" ? { innerText: " Test Circle " } : null,
    innerText: "配置スペース\n1日目(火)東1イ29ab\n東1ホール",
    closest: () => ({
      querySelectorAll: () => [
        { href: "https://twitter.com/sample", closest: () => null },
        { href: "https://shop.example/circle", closest: () => null },
        {
          href: "https://shop.example/menu",
          innerText: "お品書き",
          closest: () => null,
        },
        { href: "https://webcatalog.circle.ms/map", closest: () => null },
        { href: "https://pixiv.net/artworks/1234", closest: () => ({}) },
      ],
    }),
  };
  const read = runInNewContext("(" + catalogPanel.toString() + ")", {
    document: { querySelectorAll: () => [], querySelector: () => base },
    location: new URL(target.url),
    URL,
  });
  const result = await read({ action: "mapCuts", ...target });
  assert.deepEqual(structuredClone(result.rows), [
    {
      webId: "456",
      day: 1,
      space: "イ29ab",
      name: "Test Circle",
      menuUrl: "https://shop.example/menu",
      socialUrls: ["https://twitter.com/sample", "https://shop.example/circle"],
    },
  ]);
  for (const override of [
    { day: 2 },
    { block: "I" },
    { profileId: "789" },
    { spaces: ["イ30"] },
  ])
    assert.equal(
      (await read({ action: "mapCuts", ...target, ...override })).status,
      "empty",
    );
});

test("profile reader keeps credit links visible but excludes them from account discovery", async () => {
  const target = mapRequest({ day: 1, spaces: ["イ29"], profileId: "456" });
  const credited = "https://www.pixiv.net/users/123";
  const own = "https://twitter.com/sample";
  const anchors = [
    {
      href: credited,
      closest: (selector) => selector.includes(".circle-description") ? {} : null,
    },
  ];
  const base = {
    innerText: "1日目(火)東1イ29ab",
    closest: () => ({ querySelectorAll: () => anchors }),
  };
  const read = runInNewContext("(" + catalogPanel.toString() + ")", {
    document: { querySelectorAll: () => [], querySelector: () => base },
    location: new URL(target.url),
    URL,
  });
  const profile = async () =>
    structuredClone((await read({ action: "mapCuts", ...target })).rows[0]);
  assert.deepEqual((await profile()).profileUrls, []);
  anchors.push({ href: own, closest: () => null });
  const row = await profile();
  assert.deepEqual(row.socialUrls, [credited, own]);
  assert.deepEqual(row.profileUrls, [own]);
  // A repeated URL is eligible if it also has a direct profile button.
  anchors.push({ href: credited, closest: () => null });
  const repeated = await profile();
  assert.deepEqual(repeated.profileUrls ?? repeated.socialUrls, [credited, own]);
});

test("a 429 with no Retry-After cools down across requests and expires", async () => {
  const { run, visits, advance } = fixture(429, undefined, null);
  await assert.rejects(run({ action: "open" }), /限流/);
  const search = { action: "search", query: "new" };
  await assert.rejects(run(search), /60 秒/);
  assert.equal(visits.length, 1);
  advance(60001);
  await assert.rejects(run(search), /限流/);
  assert.equal(visits.length, 2);
  assert.deepEqual(mapRequest({ day: 1, block: "", spaces: ["A01A"] }).spaces, [
    "A01",
  ]);
});

test("resume after throttling and repeated searches after errors revisit the list", async () => {
  for (const status of [429, 503]) {
    const { run, visits, advance, recover } = fixture(status);
    const search = { action: "search", query: "MochiPeach" };
    await assert.rejects(run(search), status === 429 ? /限流/ : /503/);
    assert.equal((await run({ action: "watch" })).status, "idle");
    advance(120001);
    recover();
    const result = await run(status === 429 ? { action: "resume" } : search);
    assert.equal(result.status, "ready");
    assert.deepEqual(visits, [visits[0], visits[0]]);
  }
});

test("only explicit retries navigate again after an empty date viewport", async () => {
  const { run, visits, setBlank } = fixture();
  const search = { action: "search", query: "", day: 3 };
  setBlank(true);
  assert.equal((await run(search)).status, "empty");
  await run({ action: "watch" });
  assert.equal(visits.length, 1);
  await run(search);
  assert.equal(visits.length, 2);
  setBlank(false);
  assert.equal((await run({ action: "watch" })).status, "ready");
  await run(search);
  assert.equal(visits.length, 2);
  setBlank(true);
  await run({ ...search, query: "no-match" });
  await run({ ...search, query: "no-match" });
  assert.equal(visits.length, 3);
});

test(
  "cancelling a slow directory paint releases the reader for the latest day",
  { timeout: 3000 },
  async () => {
    const waiting = Promise.withResolvers();
    const stalled = Promise.withResolvers();
    let url = "about:blank";
    const page = {
      url: () => url,
      async goto(href) {
        url = href;
        return { status: () => 200, ok: () => true };
      },
      locator: () => ({
        first: () => ({
          async waitFor() {
            if (url.includes("day=2")) {
              waiting.resolve();
              await stalled.promise;
            }
          },
        }),
      }),
      async waitForLoadState() {},
      async evaluate(fn) {
        return fn === readCards ? { total: 1, cards: [sample] } : true;
      },
    };
    const { run } = createWebCatalog(async () => ({
      pages: () => [page],
      once() {},
    }));
    const first = new AbortController();
    const pending = run({ action: "search", query: "", day: 2 }, first.signal);
    await waiting.promise;
    const latest = run({ action: "search", query: "", day: 3 });
    first.abort();
    try {
      await assert.rejects(pending, { name: "AbortError" });
      assert.match((await latest).url, /day=3/);
    } finally {
      stalled.resolve();
    }
  },
);

test(
  "cancelling a private navigation frees the reader before goto times out",
  { timeout: 3000 },
  async () => {
    const navigating = Promise.withResolvers();
    const stalled = Promise.withResolvers();
    let closed = false;
    const page = {
      url: () => "about:blank",
      goto() {
        navigating.resolve();
        return stalled.promise;
      },
      async close() {
        closed = true;
        stalled.reject(Error("closed"));
      },
    };
    const { run } = createWebCatalog(async () => ({
      pages: () => [page],
      once() {},
    }));
    const ctrl = new AbortController();
    const pending = run({ action: "search", query: "", day: 2 }, ctrl.signal);
    await navigating.promise;
    ctrl.abort();
    await assert.rejects(pending, { name: "AbortError" });
    assert.equal(closed, true);
  },
);

test("visible cuts release a partial batch promptly and allow a slow retry", async () => {
  let now = 0;
  const images = [0, 4000].map((ready) => ({
    src: "https://webcatalog.circle.ms/Spa/CachedImage/" + ready,
    loading: "lazy",
    get complete() {
      return now >= ready;
    },
    get naturalWidth() {
      return this.complete ? 60 : 0;
    },
  }));
  const cards = images.map((image, i) => ({
    getClientRects: () => [{}],
    getAttribute: () => String(i + 1),
    querySelector: () => ({
      textContent: "1日目 東「ア」16" + (i ? "b" : "a"),
    }),
    querySelectorAll: () => [image],
  }));
  const read = runInNewContext("(" + catalogPanel.toString() + ")", {
    URL,
    location: new URL("https://webcatalog.circle.ms/circle/list"),
    getComputedStyle: () => ({ visibility: "visible" }),
    Date: { now: () => now },
    setTimeout(fn, ms) {
      now += ms;
      fn();
    },
    document: {
      title: "C109",
      querySelector: () => null,
      querySelectorAll: (s) => (s === "[data-webcatalog-wcid]" ? cards : []),
    },
  });
  const run = (visibleCuts) =>
    read({
      action: "mapCuts",
      ...mapRequest({ day: 1, spaces: ["ア16"], visibleCuts }),
    });
  const partial = await run(true);
  assert.deepEqual([...partial.targetIds], ["1", "2"]);
  assert.ok(now >= 500 && now < 650);
  assert.equal(images[1].loading, "eager");
  assert.equal(images[1].complete, false);
  now = -3000;
  await run(true);
  assert.ok(now >= -500 && now < -400);
  now = 0;
  await run(false);
  assert.ok(now >= 4000 && now < 4100);
  assert.equal(images[1].complete, true);
});

test("private directory reads every label without waiting for artwork and waits for an append", async () => {
  const url = "https://webcatalog.circle.ms/circle/list";
  const list = {
    scrollHeight: 12000,
    clientHeight: 1000,
    scrollTop: 0,
    scrollBy({ top }) {
      this.scrollTop += top;
    },
    querySelectorAll: () => [],
  };
  const card = (i) => ({
    getAttribute: () => String(i + 1),
    parentElement: list,
    innerText: sample.text,
    getBoundingClientRect: () => ({
      width: 100,
      height: 100,
      top: i * 120,
      bottom: i * 120 + 100,
      left: 0,
      right: 100,
    }),
    querySelectorAll: () => [],
  });
  const cards = Array.from({ length: 100 }, (_, i) => card(i));
  const scope = {
    URL,
    location: new URL(url),
    innerHeight: 1000,
    innerWidth: 1440,
    CSS: { escape: String },
    document: {
      scrollingElement: list,
      querySelector: () => cards[0],
      querySelectorAll: () => cards,
    },
  };
  let appends = 0;
  scope.setTimeout = (resume) => {
    assert.equal(list.scrollTop, list.scrollHeight - list.clientHeight);
    appends++;
    cards.push(card(100), card(101));
    resume();
  };
  const page = {
    url: () => url,
    locator: () => ({ first: () => ({ async waitFor() {} }) }),
    async waitForLoadState() {},
    async evaluate(fn, arg) {
      if (fn !== readCards) return true;
      return structuredClone(
        await runInNewContext("(" + fn.toString() + ")(arg)", { ...scope, arg }),
      );
    },
  };
  const { run } = createWebCatalog(async () => ({
    pages: () => [page],
    once() {},
  }));
  const input = { directory: true, directoryUrl: url };
  const first = await run({ ...input, action: "resume" });
  assert.equal(first.pageSize, 100);
  assert.equal(first.rows.length, 100);
  assert.equal(first.more, true);
  assert.deepEqual(
    first.visibleIds,
    Array.from({ length: 100 }, (_, i) => String(i + 1)),
  );
  assert.equal(list.scrollTop, 0);
  const known = Object.fromEntries(
    first.rows.map((r) => [r.webId, r.revision]),
  );
  const watch = await run({ ...input, action: "watch", known });
  assert.equal(watch.rows.length, 0);
  assert.deepEqual(watch.visibleIds, first.visibleIds);
  assert.equal(appends, 0);
  const next = await run({ ...input, action: "next", offset: 100, known });
  assert.equal(appends, 1);
  assert.deepEqual(next.visibleIds, ["101", "102"]);
  assert.equal(next.more, false);
  assert.equal(next.atStart, false);
});

test("a short batch must finish mounting its names before it can end the list", async () => {
  let paints = 0;
  const cards = Array.from({ length: 100 }, (_, i) => ({
    getAttribute: () => String(i),
    querySelector: () => ({ textContent: paints || i !== 2 ? "label" : "" }),
  }));
  const run = () =>
    runInNewContext(
      "(" +
        directoryPaint.toString() +
        ")({selector:'card',offset:0,size:100})",
      {
        document: {
          querySelectorAll: () =>
            cards.slice(0, paints === 0 ? 3 : paints === 1 ? 20 : 100),
        },
        requestAnimationFrame(fn) {
          paints++;
          fn();
        },
      },
    );
  await run();
  assert.equal(paints, 2);
  cards.length = 6;
  await run();
  assert.equal(paints, 3);
});

test("directory follows Circle's own spinner beyond 8s without another scroll", async () => {
  for (const mode of ["slow", "pending", "stalled", "idle"]) {
    let now = 0,
      scrolls = 0,
      count = 100;
    const list = {
      scrollHeight: 15000,
      clientHeight: 900,
      scrollTop: 0,
      scrollBy() {
        scrolls++;
      },
    };
    const pages = {
      nextElementSibling: {
        querySelector(selector) {
          assert.equal(selector, '[role="progressbar"]');
          return mode !== "idle" && (now > 0 || mode === "pending") ? {} : null;
        },
      },
    };
    const card = {
      parentElement: list,
      closest: () => ({ parentElement: pages }),
    };
    const read = runInNewContext("(" + readCards + ")", {
      innerHeight: 900,
      innerWidth: 1440,
      Date: { now: () => now },
      document: {
        scrollingElement: list,
        querySelector: () => card,
        querySelectorAll: () => ({ length: count }),
      },
      setTimeout(done, ms) {
        now += ms;
        if (now >= 12000 && ["slow", "pending"].includes(mode)) count += 100;
        done();
      },
    });
    await read({ selector: "card", scroll: true, pageStart: 100 });
    assert.equal(scrolls, mode === "pending" ? 0 : 1);
    const expected =
      mode === "idle" ? 8000 : mode === "stalled" ? 30000 : 12000;
    assert.ok(now >= expected && now < expected + 100, mode);
  }
});
