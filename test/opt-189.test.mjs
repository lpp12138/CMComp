import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build } from "vite";

test("map rows retain subscriptions and compensate height changes through fast scrolling", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium) {
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel });
        break;
      } catch {}
    }
  }
  if (!browser) return t.skip("Chromium unavailable");
  t.after(() => browser.close());
  const cacheDir = await mkdtemp(join(tmpdir(), "cm189-"));
  t.after(() => rm(cacheDir, { recursive: true, force: true }));
  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {MapListRows} from "/src/MapListRows.jsx";
    const rows = Array.from({ length: 2000 }, (_, id) => ({ id }));
    const root = createRoot(document.querySelector("main"));
    window.render = (selected, hidden = false) => root.render(
      React.createElement(MapListRows, { rows, map: true, selected, hidden },
        ({id}) => React.createElement("article", {key:id}, id))
    );
    render(null);
  `;
  const { output } = await build({
    configFile: false,
    cacheDir,
    logLevel: "error",
    envFile: false,
    build: {
      write: false,
      rolldownOptions: {
        input: "map189",
        output: { codeSplitting: false },
      },
    },
    plugins: [
      {
        name: "map189",
        resolveId: (id) => (id === "map189" ? id : null),
        load: (id) => (id === "map189" ? fixture : null),
      },
    ],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(
    "<style>*{margin:0}.rows{height:500px; overflow:auto}article{height:100px}</style><main></main>",
  );
  await page.evaluate(() => {
    window.stats = {
      created: 0,
      disconnected: 0,
      added: 0,
      removed: 0,
      duplicate: 0,
      dropped: 0,
    };
    window.targets = new Set();
    window.ResizeObserver = class extends ResizeObserver {
      constructor(fn) {
        super(fn);
        stats.created++;
      }
      observe(el) {
        if (targets.has(el)) stats.duplicate++;
        targets.add(el);
        super.observe(el);
      }
      unobserve(el) {
        if (el.isConnected)
          throw new Error("Detached observer from retained row");
        targets.delete(el);
        stats.dropped++;
        super.unobserve(el);
      }
      disconnect() {
        stats.disconnected++;
        targets.clear();
        super.disconnect();
      }
    };
    for (const [method, count] of [
      ["addEventListener", "added"],
      ["removeEventListener", "removed"],
    ]) {
      const orig = EventTarget.prototype[method];
      EventTarget.prototype[method] = function (type, ...args) {
        if (
          (this === window && ["scroll", "resize"].includes(type)) ||
          (this.className === "rows" && type === "scroll")
        )
          stats[count]++;
        return orig.call(this, type, ...args);
      };
    }
  });
  await page.addScriptTag({
    content: output.find((f) => f.type === "chunk").code,
    type: "module",
  });
  await page.waitForSelector("article", { timeout: 5000 });
  const result = await page.evaluate(async () => {
    const settle = async () => {
      for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
    };
    const el = document.querySelector(".rows");
    const seen = [];
    const sample = () => {
      const entries = [...el.querySelectorAll("article")];
      seen.push([
        document.elementFromPoint(5, 5).textContent,
        targets.size === entries.length + 1 &&
          targets.has(el) &&
          entries.every((row) => targets.has(row)),
      ]);
    };
    for (const y of [75000, 150000, 20000, 20600]) {
      el.scrollTop = y;
      await settle();
      sample();
    }
    el.querySelector("article").style.height = "180px";
    await settle();
    sample();
    const y = el.scrollTop;
    render(1300);
    await settle();
    const selected = document.elementFromPoint(5, 250).textContent;
    render(null, true);
    await settle();
    return { seen, y, selected, stats, remaining: targets.size };
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(
    result.seen,
    ["750", "1500", "200", "206", "206"].map((id) => [id, true]),
  );
  assert.equal(result.y, 20680);
  assert.equal(result.selected, "1300");
  assert.equal(result.remaining, 0);
  const { dropped, ...counts } = result.stats;
  assert.deepEqual(counts, {
    created: 1,
    disconnected: 1,
    added: 3,
    removed: 3,
    duplicate: 0,
  });
  assert.ok(dropped > 0);
});
