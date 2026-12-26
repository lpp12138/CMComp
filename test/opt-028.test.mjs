import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("directory polling and cancelled booth reads", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { useFeed } from "/src/WebCatalog.jsx";
    window.calls = [];
    window.first = Promise.withResolvers();
    window.second = Promise.withResolvers();
    window.polls = new Set();
    const start = window.setInterval, stop = window.clearInterval;
    window.setInterval = (fn, delay, ...args) => {
      const id = start(fn, delay, ...args);
      if (delay === 3500) polls.add(id);
      return id;
    };
    window.clearInterval = id => { polls.delete(id); stop(id); };
    window.hide = value => {
      Object.defineProperty(document, "hidden", {value, configurable:true});
      document.dispatchEvent(new Event("visibilitychange"));
    };
    hide(true);
    const rows = [];
    function App() {
      window.feed = useFeed(true, rows, () => {}, null, () => {});
      return null;
    }
    window.root = createRoot(document.body);
    root.render(React.createElement(App));
  `;
  const agent = `
    export function agentRequest(_, {action}, signal) {
      calls.push(action);
      if (action !== "mapCuts") return {status:"idle"};
      if (!window.firstSignal) {
        window.firstSignal = signal;
        return first.promise;
      }
      if (signal === firstSignal) return {status:"empty"};
      return second.promise;
    }
  `;
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: "opt-028" } },
    plugins: [
      {
        name: "opt-028",
        resolveId: (id) => (id === "opt-028" ? id : null),
        load(id) {
          if (id === "opt-028") return fixture;
          if (id.endsWith("/src/agent.js")) return agent;
          if (id.endsWith("/src/personal.js"))
            return "export function personalApi(){throw Error('unexpected write')}";
        },
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  async function open(t) {
    const page = await browser.newPage();
    t.after(() => page.close());
    page.setDefaultTimeout(5000);
    await page.route("**/*", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><body></body>",
      }),
    );
    await page.goto("http://catalog.invalid/");
    await page.addScriptTag({
      type: "module",
      content: output.find((f) => f.isEntry).code,
    });
    await page.waitForFunction(
      () => window.calls?.includes("resume") && !feed.busy,
    );
    return page;
  }

  await t.test(
    "197 pauses polling while hidden and refreshes on return",
    async (t) => {
      const page = await open(t);
      assert.deepEqual(
        await page.evaluate(async () => {
          const counts = [polls.size];
          calls.length = 0;
          for (const hidden of [false, true, false]) {
            hide(hidden);
            counts.push(polls.size);
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
          root.unmount();
          hide(false);
          return [counts, polls.size, calls];
        }),
        [[0, 1, 0, 1], 0, ["watch", "watch"]],
      );
    },
  );

  await t.test(
    "028 a cancelled lookup with no eligible days cannot publish",
    async (t) => {
      const page = await open(t);
      await page.evaluate(async () => {
        hide(false);
        const old = feed.searchDirectory("金 東イ29", 1);
        feed.searchDirectory("东 K37a", 2);
        await old;
      });
      await page.waitForFunction(
        () => feed.busy && feed.keyword.includes("K37a"),
      );
      assert.deepEqual(await page.evaluate(() => [feed.applied, feed.day]), [
        "东 K37a",
        2,
      ]);
    },
  );

  await t.test(
    "028 superseded empty lookup cannot request other days",
    async (t) => {
      const page = await open(t);
      await page.evaluate(async () => {
        hide(false);
        const old = feed.searchDirectory("东 K36a", 1);
        first.resolve({ status: "empty" });
        // Let the network-level abort check pass before superseding the read.
        await Promise.resolve();
        feed.searchDirectory("东 K37a", 2);
        await old;
      });
      await page.waitForFunction(
        () => feed.busy && feed.keyword.includes("K37a"),
      );
      assert.deepEqual(
        await page.evaluate(() => [
          firstSignal.aborted,
          feed.applied,
          feed.day,
          calls.filter((c) => c === "mapCuts").length,
        ]),
        [true, "东 K37a", 2, 2],
      );
    },
  );
});
