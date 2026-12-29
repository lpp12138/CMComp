import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";
import { advanceDirectory } from "../src/feed.js";

test("a longer shared order cannot override a changed page or the official end", () => {
  const url = "https://webcatalog.circle.ms/circle/list?keyword=books&day=1";
  const previous = {
    url, ids: ["a"], through: 1, more: true,
    order: { url, ids: ["a"], ends: [1] },
  };
  const shared = { url, ids: ["a", "b", "c"], ends: [1, 2, 3] };
  const next = (id, more, saved = shared) =>
    advanceDirectory(previous, { url, more, visibleIds: [id] }, saved).order.ids;
  assert.deepEqual(next("x", true), ["a", "x"]);
  assert.deepEqual(next("b", false), ["a", "b"]);
  assert.deepEqual(next("b", true, { ...shared, ids: ["x", "b", "c"] }), ["a", "b"]);
  assert.deepEqual(next("b", true, { ...shared, partial: true }), ["a", "b"]);
});

test("keyword edits follow the newly selected day and history scrolling cannot page the directory", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { useFeed, useEndScroll } from "/src/WebCatalog.jsx";
    const url = "https://webcatalog.circle.ms/circle/list?keyword=books&day=1";
    const booths = [{webId:"a"}, {webId:"b"}];
    const order = {url,ids:["a"],ends:[1]};
    sessionStorage["cmcomp.lastScreen"] = JSON.stringify({url,ids:["a"],more:true,order,through:1});
    localStorage["cmcomp.directoryOrders"] = JSON.stringify([{url,ids:["a","b","c"],ends:[1,2,3]}]);
    window.calls = [];
    window.turns = 0;
    window.slow = Promise.withResolvers();
    function App(){
      window.feed = useFeed(true, booths, () => {}, null, () => {});
      const [busy, setBusy] = React.useState(false);
      window.finishPage = () => setBusy(false);
      const end = useEndScroll(true, busy, lead => {
        window.turns++;
        window.lastLead = lead;
        if (window.delayPage) setBusy(true);
      }, "directory");
      return React.createElement("div", { ref:end, className:"wc-end" });
    }
    createRoot(document.getElementById("app")).render(React.createElement(App));
  `;
  const agent = `
    export async function agentRequest(_, {action, query, day}) {
      if (action === "next") return {
        status:"ready", url:feed.url, rows:[], visibleIds:["b"], more:true
      };
      if (action !== "search") {
        if (!window.passive) return {status:"idle"};
        [query,day] = window.passive;
        window.lastRead = action;
      } else {
        calls.push([query,day]);
        if (window.failNext) {
          window.failNext = false;
          throw Error("fixture failure");
        }
      }
      if (query === "books") await slow.promise;
      const url = new URL("https://webcatalog.circle.ms/circle/list");
      url.searchParams.set("keyword",query);
      url.searchParams.set("day",day);
      return {status:"ready",url:url.href,rows:[],visibleIds:[day === 2 ? "b" : "a"],more:true};
    }
  `;
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: "feed-test" } },
    plugins: [
      {
        name: "feed-test",
        resolveId: (id) => (id === "feed-test" ? id : null),
        load: (id) =>
          id === "feed-test"
            ? fixture
            : id.endsWith("/src/agent.js")
              ? agent
              : id.endsWith("/src/personal.js")
                ? "export function personalApi(){throw Error('unexpected write')}"
                : null,
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><div id="app"></div><section class="recent-searches"><button>History</button></section><aside class="ac-panel"><div class="ac-scroll">Chat</div></aside>',
    }),
  );
  await page.goto("http://catalog.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  await page.waitForFunction(() => window.feed?.message);
  // A newer tab has already saved three screens. Restoring the older
  // session without a live reader must leave the shared sequence intact.
  assert.deepEqual(
    await page.evaluate(() => JSON.parse(localStorage["cmcomp.directoryOrders"])[0].ids),
    ["a", "b", "c"],
  );
  // Confirming the second screen should retain the third in the shared
  // order without displaying it or advancing the live cursor past page two.
  await page.evaluate(() => feed.next());
  await page.waitForFunction(
    () => JSON.parse(sessionStorage["cmcomp.lastScreen"]).through === 2,
  );
  assert.deepEqual(
    await page.evaluate(() => {
      const { ids, ends } = JSON.parse(localStorage["cmcomp.directoryOrders"])[0];
      return [feed.rows.map((row) => row.webId), ids, ends];
    }),
    [["a", "b"], ["a", "b", "c"], [1, 2, 3]],
  );
  await page.evaluate(() => {
    feed.searchDirectory("books", 2);
  });
  await page.waitForFunction(() => feed.busy);
  await page.waitForFunction(
    () =>
      new URL(
        JSON.parse(sessionStorage["cmcomp.lastScreen"]).url,
      ).searchParams.get("day") === "2",
  );
  const pending = await page.evaluate(() => [
    feed.day,
    feed.rows.length,
    !!feed.more,
  ]);
  await page.evaluate(() => feed.setKeyword("comics", true));
  await page.waitForFunction(() => calls.length === 2 && !feed.busy);
  await page.evaluate(() => slow.resolve());
  const wheel = async (selector) => {
    await page.locator(selector).dispatchEvent("wheel", { deltaY: 123 });
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    return page.evaluate(() => turns);
  };
  const history = await wheel(".recent-searches button");
  const chat = await wheel(".ac-scroll");
  const directory = await wheel(".wc-end");
  assert.deepEqual(
    {
      pending,
      history,
      chat,
      directory,
      ...(await page.evaluate(() => ({
        calls,
        day: feed.day,
        ids: feed.rows.map((b) => b.webId),
        keyword: feed.keyword,
      }))),
    },
    {
      pending: [2, 0, false],
      history: 0,
      chat: 0,
      directory: 1,
      calls: [
        ["books", 2],
        ["comics", 2],
      ],
      day: 2,
      ids: ["b"],
      keyword: "comics",
    },
  );

  // The old viewport can still answer focus polling after a failed search.
  // It must not rewrite the chosen day or replace the error.
  async function failSearch(day) {
    await page.evaluate((day) => {
      window.failNext = true;
      return feed.searchDirectory("comics", day);
    }, day);
    await page.waitForFunction(() => feed.message === "fixture failure");
  }
  await failSearch(1);
  await page.evaluate(() => {
    window.passive = ["comics", 2];
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForFunction(() => window.lastRead === "watch");
  const state = () =>
    page.evaluate(async () => {
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      return [feed.day, feed.keyword, feed.rows.length, feed.message];
    });
  assert.deepEqual(await state(), [1, "comics", 0, "fixture failure"]);
  await page.evaluate(() => {
    window.passive = ["old", 1];
    return feed.run("resume");
  });
  assert.deepEqual((await state()).slice(0, 3), [1, "comics", 0]);

  // A matching viewport can finish late, and a manual retry must also work.
  await page.evaluate(() => {
    window.passive = ["comics", 1];
    return feed.run("watch");
  });
  assert.deepEqual(await state(), [1, "comics", 1, ""]);
  await failSearch(2);
  await page.evaluate(() => {
    window.passive = null;
    return feed.searchDirectory(feed.keyword);
  });
  assert.deepEqual(await state(), [2, "comics", 1, ""]);
  assert.deepEqual(await page.evaluate(() => calls.at(-1)), ["comics", 2]);

  // Picking another history item can change only the query, not the day.
  await page.evaluate(() => {
    window.failNext = true;
    feed.setKeyword("catalog");
    return feed.searchDirectory("catalog", 2);
  });
  await page.waitForFunction(() => feed.message === "fixture failure");
  await page.evaluate(() => {
    window.passive = ["comics", 2];
    return feed.run("watch");
  });
  assert.deepEqual(await state(), [2, "catalog", 0, "fixture failure"]);

  // A day-only navigation also has an explicit target, even without a keyword.
  await page.evaluate(() => {
    window.failNext = true;
    feed.setKeyword("");
    return feed.searchDirectory("", 1);
  });
  await page.waitForFunction(() => feed.day === 1 && !feed.busy);
  await page.evaluate(() => {
    window.passive = ["", 2];
    return feed.run("watch");
  });
  assert.deepEqual(await state(), [1, "", 0, "fixture failure"]);
  await page.evaluate(() => {
    window.passive = ["comics", 1];
    return feed.run("resume");
  });
  assert.deepEqual((await state()).slice(0, 3), [1, "", 0]);
  assert.equal(await page.evaluate(() => localStorage["cmcomp.directoryDay"]), "1");
  await page.evaluate(() => {
    window.passive = ["", 1];
    return feed.run("watch");
  });
  assert.deepEqual(await state(), [1, "", 1, ""]);
  await page.waitForFunction(() =>
    JSON.parse(localStorage["cmcomp.directoryOrders"])[0].url === feed.url,
  );

  // Exercise the real hook with a 1px/ms wheel and a simulated slow page.
  // The same distance should be considered near only after that sample.
  await page.setViewportSize({ width: 800, height: 800 });
  await page.evaluate(() => {
    window.delayPage = true;
    window.turns = 0;
    window.advance = 0;
    const clock = performance.now.bind(performance);
    performance.now = () => clock() + window.advance;
  });
  const step = (distance, delta = 45, finish = false) =>
    page.evaluate(async ({ distance, delta, finish }) => {
      const el = document.querySelector(".wc-end");
      el.style.marginTop = (innerHeight + distance) + "px";
      if (finish) {
        window.advance += 4000;
        window.finishPage();
      }
      if (delta)
        el.dispatchEvent(new WheelEvent("wheel", { deltaY: delta, bubbles: true }));
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      return window.turns;
    }, { distance, delta, finish });
  assert.equal(await step(2600), 0);
  assert.equal(await step(1800), 1);
  assert.equal(await page.evaluate(() => window.lastLead), 2200);
  assert.equal(await step(0, 0, true), 1, "settling alone does not load another page");
  assert.equal(await step(2600), 2);
  assert.ok((await page.evaluate(() => window.lastLead)) >= 3080);
  assert.equal(await step(0), 2, "a gesture while busy waits");
  assert.equal(await step(0, -45), 2);
  assert.equal(await step(0, 0, true), 2, "reversing drops the queued gesture");
  assert.equal(await step(4600, 180), 3, "fast scrolling can reach nearly six screens ahead");
  assert.equal(await step(0, 0, true), 3);
  await page.evaluate(() =>
    Object.defineProperty(navigator, "connection", { value: { saveData: true } }),
  );
  assert.equal(await step(100, 180), 3);
  assert.equal(await step(-10), 4, "Save-Data still allows reaching the end");
});
