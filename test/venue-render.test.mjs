import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";
import { desks } from "../src/venueData.js";

test("typing in the venue search leaves the canvas intact while panning and language changes redraw it", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {flushSync} from "react-dom";
    import Venue from "/src/Venue.jsx";
    import {syncLanguage} from "/src/i18n.js";
    const root = createRoot(document.getElementById("app"));
    const props = {booths: [], purchases: [], event: "C109", scope: "test", day: 1};
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    window.paints = 0;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.closest(".cm-venue")) window.paints++;
      return clear.apply(this, args);
    };
    window.refresh = (patch) => {
      Object.assign(props, patch);
      syncLanguage();
      flushSync(() => root.render(React.createElement(Venue, props)));
    };
    refresh();
  `;
  const { output } = await build({
    define: { "import.meta.env.MODE": JSON.stringify("production") },
    logLevel: "error",
    envFile: false,
    build: {
      write: false,
      rolldownOptions: {
        input: "venue-test",
        output: { codeSplitting: false },
      },
    },
    plugins: [
      {
        name: "venue-test",
        resolveId: (id) => (id === "venue-test" ? id : null),
        load: (id) => (id === "venue-test" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", hasTouch: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><style>.cm-venue{width:800px;height:500px;touch-action:none}</style><div id="app" class="canvas"></div>',
    }),
  );
  await page.goto("http://venue.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  await page.waitForFunction(() => window.paints > 0);
  assert.deepEqual(errors, []);
  const paints = () =>
    page.evaluate(async () => {
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      return window.paints;
    });
  const initial = await paints();
  assert.ok(initial > 0);
  const input = page.locator(".cv-find input");
  for (const value of ["ア", "ア1", "ア16"]) {
    await input.fill(value);
    await paints();
  }
  assert.equal(await input.inputValue(), "ア16");
  assert.equal(await paints(), initial);
  await page.locator(".cm-venue").press("ArrowRight");
  const moved = await paints();
  assert.ok(moved > initial);
  await page.evaluate(() => {
    localStorage["cmcomp.lang"] = "en";
    refresh();
  });
  const translated = await paints();
  assert.ok(translated > moved);
  await page.evaluate(() => refresh());
  assert.equal(await paints(), translated);
  await page.evaluate(() =>
    refresh({
      booths: [
        {
          id: "a",
          day: 1,
          hall: "东7",
          space: "A01a",
          name: "A",
          marked: true,
        },
      ],
    }),
  );
  assert.ok((await paints()) > translated);
  assert.deepEqual(errors, []);

  await t.test("the genre legend keeps its wheel events", async () => {
    await page.evaluate(() => {
      localStorage["cmcomp.layers.v2"] = JSON.stringify({
        preset: "custom",
        layers: { genre: true, scale: true },
      });
      refresh({ key: "focus", booths: [] });
    });
    const map = page.locator(".cm-venue");
    const legend = page.locator(".atlas-genre-key span").first();
    await legend.waitFor();
    const wheel = (target) =>
      target.evaluate((node) =>
        node.dispatchEvent(
          new WheelEvent("wheel", {
            bubbles: true,
            cancelable: true,
            deltaY: -100,
          }),
        ),
      );
    const before = await paints();
    assert.equal(await wheel(legend), true);
    assert.equal(await paints(), before);
    assert.equal(await wheel(map), false);
    assert.ok((await paints()) > before);
    await page.evaluate(() => {
      localStorage.removeItem("cmcomp.layers.v2");
      refresh({ key: "reset" });
    });
    await legend.waitFor({ state: "detached" });
    await paints();
  });

  await t.test("only a focused map consumes arrows", async () => {
    const map = page.locator(".cm-venue");
    await page.evaluate(() => {
      document.activeElement.blur();
      document.body.style.minHeight = "300vh";
      window.scrollTo(0, 0);
    });
    const zoomed = await paints();
    await page.keyboard.press("ArrowDown");
    assert.equal(await paints(), zoomed);
    await page.waitForFunction(() => window.scrollY > 0);
    await page.locator(".cv-groups button").first().press("ArrowRight");
    assert.equal(await paints(), zoomed);
    await page.locator(".cv-find input").press("ArrowLeft");
    assert.equal(await paints(), zoomed);
    await map.press("Shift+ArrowRight");
    assert.ok((await paints()) > zoomed);
    await page.evaluate(() => {
      document.body.style.minHeight = "";
    });
  });

  await t.test("keyboard zoom, search and panel dismissal stay on the map", async () => {
    const map = page.locator(".cm-venue");
    const initial = await paints();
    await map.press("=");
    const zoomed = await paints();
    assert.ok(zoomed > initial);
    await map.press("-");
    assert.ok((await paints()) > zoomed);
    await map.press("/");
    assert.ok(await input.evaluate((el) => el === document.activeElement));
    const prior = await paints();
    await page.keyboard.press("=");
    assert.equal(await input.inputValue(), "=");
    assert.equal(await paints(), prior);
    await page.locator(".atlas-menu button").first().click();
    await page.locator(".atlas-panel").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".atlas-panel").waitFor({ state: "hidden" });
    assert.ok(await map.evaluate((el) => el === document.activeElement));
    assert.deepEqual(errors, []);
  });

  await t.test("only primary clicks add barriers or place booths", async () => {
    await page.evaluate(() => {
      localStorage["cmcomp.lang"] = "zh-CN";
      window.placements = [];
      refresh({
        booths: [],
        onFavorite: () => {},
        onPlace: (x, y) => window.placements.push([x, y]),
      });
    });
    const map = page.locator(".cm-venue");
    await page.locator(".cv-groups button").nth(1).click();
    await page.getByRole("button", { name: "步行路线" }).click();
    await page.locator("summary").filter({ hasText: "临时封闭" }).click();
    await page.getByText("在图上标记封闭点").click();
    await map.click({ button: "right" });
    assert.equal(await page.locator(".cm-venue.is-placing").count(), 1);
    await map.click();
    assert.equal(await page.getByText("撤销", { exact: true }).count(), 1);
    await page.getByRole("button", { name: "步行路线" }).click();
    await page.evaluate(() => refresh({ placing: true }));
    await map.click({ button: "right" });
    assert.deepEqual(await page.evaluate(() => window.placements), []);
    await map.click();
    assert.equal(await page.evaluate(() => window.placements.length), 1);
    assert.deepEqual(errors, []);
  });

  await t.test("pinching, cancelling and releasing far away cannot place a booth", async () => {
    await page.evaluate(() => {
      window.placements = [];
      refresh({
        placing: true,
        onPlace: (x, y) => window.placements.push([x, y]),
      });
    });
    const map = page.locator(".cm-venue");
    const { x, y, width, height } = await map.boundingBox();
    const a = { id: 1, x: x + width / 2 - 40, y: y + height / 2 };
    const b = { ...a, id: 2, x: a.x + 80 };
    const client = await page.context().newCDPSession(page);
    const touch = (type, ...touchPoints) =>
      client.send("Input.dispatchTouchEvent", { type, touchPoints });
    const paperWidth = () =>
      page.locator(".cv-paper").evaluate((el) => parseFloat(el.style.width));
    const initial = await paperWidth();
    await touch("touchStart", a);
    await touch("touchStart", a, b);
    await touch("touchMove", { ...a, x: a.x - 40 }, { ...b, x: b.x + 40 });
    await touch("touchEnd");
    await paints();
    assert.ok(Math.abs((await paperWidth()) - 2 * initial) < 1);
    await touch("touchStart", a);
    await touch("touchCancel");

    // Coalesced input can omit the last move before a release.
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await map.dispatchEvent("pointerup", {
      pointerId: 1,
      pointerType: "mouse",
      clientX: b.x,
      clientY: b.y,
    });
    await page.mouse.up();
    assert.equal(await page.evaluate(() => window.placements.length), 0);
    await page.touchscreen.tap(a.x, a.y);
    assert.equal(await page.evaluate(() => window.placements.length), 1);
    assert.deepEqual(errors, []);
  });

  await t.test("dragging from a map pin pans, tapping it opens the booth once", async () => {
    await page.addStyleTag({
      content: ".cm-venue{position:relative}.cv-pin{position:absolute}",
    });
    await page.evaluate(({ x, y, floor }) => {
      localStorage["cmcomp.atlas.v3.C109.1.personal"] = JSON.stringify({
        x, y, floor, k: 8,
      });
      window.selections = [];
      refresh({
        key: "pin",
        placing: false,
        selectedId: "a",
        onSelect: (id) => window.selections.push(id),
        booths: [
          { id: "a", day: 1, hall: "东7", name: "A", space: "A01a", marked: true },
        ],
      });
    }, desks.get("A01"));
    const pin = page.locator(".cv-pin");
    const { x, y } = await pin.boundingBox();
    await page.mouse.move(x + 5, y + 5);
    await page.mouse.down();
    await page.mouse.move(x + 45, y + 5);
    await page.mouse.up();
    await paints();
    assert.ok(Math.abs((await pin.boundingBox()).x - x - 40) < 1);
    assert.deepEqual(await page.evaluate(() => window.selections), []);
    await pin.tap();
    assert.deepEqual(await page.evaluate(() => window.selections), ["a"]);
    await pin.press("Enter");
    assert.deepEqual(await page.evaluate(() => window.selections), ["a", "a"]);
    assert.deepEqual(errors, []);
  });

  await t.test("tiny split desks zoom first and drifting across the divider keeps the initial side", async () => {
    await page.evaluate(({ x, y, floor }) => {
      localStorage["cmcomp.atlas.v3.C109.1.personal"] = JSON.stringify({
        x, y, floor, k: 18,
      });
      window.selections = [];
      refresh({
        key: "split",
        placing: false,
        selectedId: null,
        onSelect: (id) => window.selections.push(id),
        onFavorite: (b) => window.selections.push("favorite:" + b.id),
        booths: ["a", "b"].map((id) => ({
          id, day: 1, hall: "东7", name: id, space: "A01" + id, marked: true,
        })),
      });
    }, desks.get("A01"));
    const map = page.locator(".cm-venue");
    const rect = await map.boundingBox();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await page.touchscreen.tap(x - 8, y);
    assert.equal(await page.locator(".cv-info .cv-circle").count(), 2);
    assert.deepEqual(await page.evaluate(() => window.selections), []);
    const client = await page.context().newCDPSession(page);
    const touch = (type, ...touchPoints) =>
      client.send("Input.dispatchTouchEvent", { type, touchPoints });
    await touch("touchStart", { x: x - 2, y });
    await touch("touchMove", { x: x + 2, y });
    await touch("touchEnd");
    assert.deepEqual(await page.evaluate(() => window.selections), ["a"]);
    await touch("touchStart", { x: x + 25, y });
    await page.waitForTimeout(550);
    await touch("touchEnd");
    assert.deepEqual(await page.evaluate(() => window.selections), [
      "a",
      "favorite:b",
    ]);
    assert.deepEqual(errors, []);
  });

  await t.test("zooming out never magnifies a short fitted map", async () => {
    await page.evaluate(() => {
      localStorage["cmcomp.lang"] = "zh-CN";
      localStorage["cmcomp.layers.v2"] = JSON.stringify({
        preset: "custom",
        layers: { scale: true },
      });
      refresh({ placing: false, key: "short" });
    });
    const map = page.locator(".cm-venue");
    await map.evaluate((el) => (el.style.height = "180px"));
    await paints();
    await page.getByTitle("适应窗口").click();
    const scale = () =>
      page.locator(".atlas-scale").evaluate((el) => el.style.width);
    const fitted = await scale();
    assert.equal(fitted, "26px");
    const before = await paints();
    await map.dispatchEvent("wheel", { deltaY: 100 });
    assert.equal(await paints(), before);
    assert.equal(await scale(), fitted);
    await page.getByTitle("放大").click();
    assert.notEqual(await scale(), fitted);
    await page.getByTitle("缩小").click();
    assert.equal(await scale(), fitted);
    assert.deepEqual(errors, []);
  });

  await t.test(
    "split desks show imported progress and retain long scrolling shopping lists",
    async () => {
      await page.evaluate(({ x, y, floor }) => {
        localStorage["cmcomp.atlas.v3.C109.1.team.crowded"] = JSON.stringify({
          x,
          y,
          floor,
          k: 65,
        });
        localStorage["cmcomp.layers.v2"] = JSON.stringify({
          preset: "custom",
          layers: { purchases: true, progress: true },
        });
        const booth = { day: 1, hall: "东7", catalog: true };
        refresh({
          key: "crowded",
          team: true,
          scope: "crowded",
          booths: [
            { ...booth, id: "a", name: "A", space: "A01a", progress: "queued" },
            {
              ...booth,
              id: "b",
              name: "B",
              space: "A01b",
              progress: "pending",
            },
          ],
          purchases: Array.from({ length: 60 }, (_, n) => ({
            boothId: "a",
            name: "Item " + n,
            quantity: 1,
          })),
        });
      }, desks.get("A01"));
      const list = page.locator(".atlas-purchase .live-rows[data-scroll]");
      await list.waitFor();
      assert.equal(await list.locator(".live-row").count(), 60);
      const before = await paints();
      await page.evaluate(() => refresh({
        purchases: Array.from({ length: 60 }, (_, n) => ({
          boothId: "a", name: "Item " + n, quantity: 1, purchased: n === 1 ? 1 : 0,
        })),
      }));
      await list.locator(".live-row[data-done]").getByText("Item 1", { exact: true }).waitFor();
      assert.equal(await paints(), before, "updating a card alone must not repaint the map");
      assert.equal(
        await page.locator('[data-side="a"] [data-progress="queued"]').count(),
        1,
      );
      assert.equal(
        await page.locator('[data-side="b"] [data-progress]').count(),
        0,
      );
      await page.evaluate(() => {
        const booth = { day: 1, hall: "东7", hasItems: true };
        refresh({
          purchases: [],
          booths: [
            {
              ...booth,
              id: "a",
              space: "A01a",
              progress: "pending",
              remaining: 0,
            },
            {
              ...booth,
              id: "b",
              space: "A01b",
              progress: "bought",
              remaining: 1,
            },
          ],
        });
      });
      await list.waitFor({ state: "detached" });
      assert.equal(
        await page.locator('[data-side="a"] [data-progress="bought"]').count(),
        1,
      );
      assert.equal(
        await page.locator('[data-side="b"] [data-progress="pending"]').count(),
        1,
      );
      assert.deepEqual(errors, []);
    },
  );
  await t.test("a wide map shows only the selected hall group purchase labels", async () => {
    await page.evaluate(() => {
      localStorage["cmcomp.lang"] = "zh-CN";
      localStorage["cmcomp.atlas.v3.C109.1.personal"] = JSON.stringify({
        x: 250, y: 350, floor: 1, k: 1.5,
      });
      localStorage["cmcomp.layers.v2"] = JSON.stringify({
        preset: "custom", layers: { purchases: true },
      });
      refresh({
        key: "area-purchases", team: true, scope: "areas", day: 1,
        booths: [
          {id:"east", day:1, hall:"东1", space:"ケ54a", name:"East 1", catalog:true},
          {id:"other", day:1, hall:"东7", space:"A01a", name:"East 7", catalog:true},
        ],
        purchases: [
          {boothId:"east",name:"First",quantity:1},
          {boothId:"other",name:"Other",quantity:1},
        ],
      });
    });
    const group = page.locator(".cv-groups button[aria-pressed=true]");
    await group.getByText("东 1·2·3",{exact:true}).waitFor();
    const own = page.locator(".atlas-purchase").filter({hasText:"ケ54a"});
    const other = page.locator(".atlas-purchase").filter({hasText:"A01a"});
    await own.waitFor();
    assert.equal(await other.count(), 0);
    await page.locator(".cv-groups button").getByText("东 7",{exact:true}).tap();
    await other.waitFor();
    assert.equal(await own.count(),0);
  });
});
