import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

// Use the real hook and session storage. Only the remote reader is replaced.
test("one next request survives directory restoration and stops on a stale cursor", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const entry = "directory-queue";
  const fixture = `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { useFeed } from "/src/WebCatalog.jsx";
    window.ids = Array.from({length:500}, (_, i) => String(10000+i));
    const booths = ids.map(webId => ({webId}));
    const url = "https://webcatalog.circle.ms/circle/list?day=1&view=web";
    const order = {url, ids:ids.slice(0,300), ends:[100,200,300], pageSize:100};
    sessionStorage["cmcomp.lastScreen"] = JSON.stringify({
      url, order, through:300, ids:order.ids, pageEnds:order.ends, more:true
    });
    window.calls = [];
    window.writes = [];
    const store = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "cmcomp.lastScreen") writes.push(JSON.parse(value).ids.length);
      return store.call(this, key, value);
    };
    window.mode = location.hash.slice(1);
    window.gate = Promise.withResolvers();
    function App() {
      const [active,setActive] = React.useState(mode !== "edit");
      React.useEffect(() => {
        if (mode === "edit" && !active) {
          feed.run("search", "earlier");
          setActive(true);
        } else if (mode === "edit") feed.setKeyword("latest", true);
      }, [active]);
      window.toggle = setActive;
      window.active = active;
      window.feed = useFeed(active, booths, () => {}, null, () => {});
      React.useEffect(() => {
        if (mode === "focus") window.dispatchEvent(new Event("focus"));
      }, []);
      return null;
    }
    createRoot(document.getElementById("app")).render(React.createElement(App));
  `;
  const agent = `
    export async function agentRequest(_, {action, directoryUrl, offset, resumeLimit, day, query}, signal) {
      calls.push([action, offset, resumeLimit]);
      if (mode === "edit") {
        window.requested = query;
        return {status:"idle"};
      }
      const batch = (n) => ({
        url:directoryUrl, status:"ready", rows:[], visibleIds:ids.slice(n,n+100),
        pageSize:100, more:true, atStart:n===0
      });
      const initial = {...batch(0), verifiedIds:ids.slice(0,300), verifiedMore:true};
      if (action === "search") return {...batch(0), url:"https://webcatalog.circle.ms/circle/list?day="+day};
      if (action === "resume") {
        if (mode === "mismatch" || mode === "replay") initial.verifiedIds[150] = "wrong";
        if (mode === "partial") initial.verifiedIds.length = 200;
        if (mode === "end") initial.verifiedMore = false;
        return initial;
      }
      if (action === "watch" && mode === "busyWatch") {
        await gate.promise;
        window.cancelled = signal.aborted;
        return {...batch(0), restarted:true};
      }
      if (action === "next") {
        if (mode === "replay" && offset === 200) await gate.promise;
        if ((mode==="pause" || mode==="change") && calls.length===2) {
          await gate.promise;
          return batch(offset);
        }
        if (mode === "stalled") return {...batch(0), restarted:true};
        if (mode === "empty") return {...batch(offset), visibleIds:[]};
        if (mode === "duplicate") return {...batch(0), atStart:false};
        if (mode === "retryDuplicate") return batch(offset-100);
        if (mode === "wrongDay") return {...batch(offset),url:directoryUrl.replace("day=1","day=2")};
        return batch(offset);
      }
      return {status:"idle"};
    }
  `;
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: entry } },
    plugins: [
      {
        name: entry,
        resolveId: (id) => (id === entry ? id : null),
        load: (id) =>
          id === entry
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
  for (const mode of [
    "warm",
    "focus",
    "edit",
    "replay",
    "partial",
    "mismatch",
    "busyWatch",
    "stalled",
    "duplicate",
    "empty",
    "wrongDay",
    "pause",
    "change",
    "end",
  ]) {
    await t.test(mode, async (t) => {
      const page = await browser.newPage();
      t.after(() => page.close());
      page.setDefaultTimeout(3500);
      await page.route("**/*", (r) =>
        r.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
      );
      await page.goto("http://catalog.invalid/#" + mode);
      await page.addScriptTag({
        type: "module",
        content: output.find((f) => f.isEntry).code,
      });
      await page.waitForFunction(() => window.calls?.length && !feed.busy);
      if (mode === "edit") {
        assert.equal(await page.evaluate(() => requested), "latest");
        return;
      }
      assert.deepEqual(await page.evaluate(() => calls[0]), ["resume", 0, 300]);
      assert.equal(await page.evaluate(() => feed.rows.length), 300);
      if (mode === "end") {
        assert.equal(await page.evaluate(() => feed.more), false);
        return;
      }
      if (mode === "busyWatch") {
        await page.evaluate(() => {
          feed.run("watch");
        });
        await page.waitForFunction(() => calls.at(-1)[0] === "watch");
      }
      await page.evaluate(() => {
        feed.next();
        feed.next();
      });
      const offsets = () =>
        page.evaluate(() =>
          calls.filter(([a]) => a === "next").map(([, n]) => n),
        );
      if (mode === "busyWatch") {
        await page.waitForFunction(() => feed.nextQueued);
        assert.deepEqual(await offsets(), []);
        await page.evaluate(() => gate.resolve());
      }
      if (mode === "replay") {
        await page.waitForFunction(() => calls.at(-1)[1] === 200);
        const saved = await page.evaluate(() => {
          const intermediate = writes.includes(200);
          window.dispatchEvent(new Event("pagehide"));
          const frame = JSON.parse(sessionStorage["cmcomp.lastScreen"]);
          gate.resolve();
          return [intermediate, frame.ids.length, frame.order.ids.length, frame.through];
        });
        assert.deepEqual(saved, [false, 200, 300, 300]);
      }
      if (mode === "pause" || mode === "change") {
        await page.waitForFunction(
          () => feed.busy && calls.at(-1)[0] === "next",
        );
        await page.evaluate(() => toggle(false));
        await page.waitForFunction(() => !active && !feed.busy);
        await page.evaluate(() => {
          if (mode === "change") feed.searchDirectory("", 2);
          gate.resolve();
          toggle(true);
        });
        if (mode === "change") {
          await page.waitForFunction(
            () => feed.day === 2 && !feed.busy && !feed.nextQueued,
          );
          assert.deepEqual(await offsets(), [300]);
          return;
        }
      }
      if (["stalled", "duplicate", "empty", "wrongDay"].includes(mode)) {
        await page.waitForFunction(
          () => feed.retryNext && !feed.busy && !feed.paging,
        );
        assert.equal(await page.evaluate(() => feed.rows.length), 300);
        assert.equal(await page.evaluate(() => feed.day), 1);
        const attempts = await offsets();
        assert.ok(attempts.length <= 5);
        await page.evaluate(() => feed.run("watch"));
        assert.deepEqual(await offsets(), attempts);
        await page.evaluate(() => {
          mode = mode === "duplicate" ? "retryDuplicate" : "retry";
          feed.next();
        });
      }
      await page.waitForFunction(
        () => feed.rows.length >= 400 && !feed.busy && !feed.paging,
      );
      if (mode === "busyWatch")
        assert.equal(await page.evaluate(() => cancelled), false);
      if (mode === "pause")
        assert.deepEqual(await page.evaluate(() => calls.map(([a]) => a)), [
          "resume",
          "next",
          "resume",
          "next",
        ]);
      if (mode === "warm") assert.deepEqual(await offsets(), [300]);
      if (mode === "partial") assert.deepEqual(await offsets(), [200, 300]);
      if (mode === "mismatch" || mode === "busyWatch")
        assert.deepEqual(await offsets(), [100, 200, 300]);
      assert.deepEqual(
        await page.evaluate(() => feed.rows.map((b) => b.webId)),
        await page.evaluate(() => ids.slice(0, 400)),
      );
    });
  }
});
