import { mockCatalogExtension } from "./catalog-extension-fixture.mjs";
import { fillSearch } from "./search-input.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.mjs";

async function directoryApp(t) {
  if (!existsSync(new URL("../dist/index.html", import.meta.url)))
    return t.skip("Run npm run build first");
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser, selectedChannel;
  if (chromium)
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, headless: true });
        selectedChannel = channel;
        break;
      } catch {}
    }
  if (!browser) return t.skip("Chrome / Chromium unavailable");

  const dir = await mkdtemp(join(tmpdir(), "cmcomp-expanded-directory-"));
  const app = createApp(dir, { CMCOMP_MODE: "combined" });
  t.after(async () => {
    await browser.close();
    const closed = once(app, "close");
    app.close();
    app.closeAllConnections();
    await closed;
    await rm(dir, { recursive: true, force: true });
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const base = "http://127.0.0.1:" + app.address().port;
  return {
    base,
    browser,
    persistent: () =>
      chromium.launchPersistentContext(join(dir, "profile"), {
        channel: selectedChannel,
        headless: true,
        locale: "zh-CN",
        serviceWorkers: "block",
      }),
  };
}

test("manual Circle search tries the original before a Japanese alias, preserves input and respects the expansion toggle", async (t) => {
  const app = await directoryApp(t);
  if (!app) return;
  const { base, browser } = app;
  const original = "蔚蓝档案";
  const alias = "ブルアカ";
  const circle = "Snow Garden";
  const catalog = "https://webcatalog.circle.ms/circle/list?day=2";
  for (const enabled of [true, false]) {
    const page = await browser.newPage({
      locale: "zh-CN",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(12000);
    const errors = [],
      calls = [],
      asks = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const button = (name) =>
      page.getByRole("button", { name, exact: true }).first();
    let screen = {
      status: "ready",
      url: catalog,
      rows: [],
      visibleIds: [],
      more: false,
    };
    await mockCatalogExtension(page);
    await page.route("**/api/agent/webcatalog", (route) => {
      const { action, query, day } = route.request().postDataJSON();
      if (action === "search") {
        calls.push([query, day]);
        const hit = query === alias;
        screen = {
          status: hit ? "ready" : "empty",
          message: hit ? "" : "当前屏幕没有社团",
          url: catalog + "&keyword=" + encodeURIComponent(query),
          rows: hit
            ? [{ webId: "9901", day: 2, space: "ア16ab", name: circle }]
            : [],
          visibleIds: hit ? ["9901"] : [],
          more: false,
        };
      }
      return route.fulfill({ json: screen });
    });
    await page.route("**/api/agent/chat", (route) => {
      asks.push(route.request().postDataJSON());
      return route.fulfill({ json: { text: JSON.stringify([alias]) } });
    });

    await page.goto(base);
    await button("本地设置").click();
    await page.getByLabel("接口地址", { exact: true }).fill(base + "/v1");
    await page.getByLabel("模型名称", { exact: true }).fill("grok-4.7-latest");
    const chatEffort = page.getByLabel("对话思考强度", { exact: true });
    assert.deepEqual(
      await chatEffort
        .locator("option")
        .evaluateAll((options) => options.map((o) => o.value)),
      ["auto", "default", "low", "medium", "high"],
    );
    await chatEffort.selectOption("high");
    await page.locator("#tab-search").click();
    const toggle = page.getByRole("checkbox", { name: "社团列表扩展搜索" });
    assert.equal(await toggle.isChecked(), true);
    const effort = page.getByLabel("扩词思考强度", { exact: true });
    await page.getByText("扩词请求设置 · 模型默认", { exact: true }).waitFor();
    await effort.selectOption("low");
    await page.getByLabel("扩词等待时间", { exact: true }).selectOption("45");
    if (!enabled) {
      await toggle.uncheck();
      assert.equal(await effort.count(), 0);
    }
    await button("保存设置").click();
    await page.reload();
    await button("本地设置").click();
    assert.equal(await chatEffort.inputValue(), "high");
    await button("社团列表").click();
    // The automatic resume should restore the second-day search context.
    await page
      .locator(".days button.active")
      .filter({ hasText: "Day 2" })
      .waitFor();
    const input = page.locator(".wc-inline input");
    await input.fill(original);
    await page
      .locator(".wc-inline")
      .getByRole("button", { name: "搜索" })
      .click();
    if (enabled) {
      await page
        .locator(".cg-name")
        .filter({ hasText: circle })
        .first()
        .waitFor();
      assert.deepEqual(calls, [
        [original, 2],
        [alias, 2],
      ]);
      assert.equal(asks.length, 1);
      assert.equal(asks[0].expandEffort, "low");
      assert.deepEqual(asks[0].messages.at(-1), {
        role: "user",
        content: original,
      });
    } else {
      await page
        .locator(".wc-status")
        .filter({ hasText: "已无匹配的社团" })
        .waitFor();
      assert.deepEqual(calls, [[original, 2]]);
      assert.equal(asks.length, 0);
    }
    assert.equal(await input.inputValue(), original);
    if (enabled) {
      await input.fill(circle);
      await page.locator(".wc-status").filter({ hasText: "已无匹配的社团" }).waitFor();
      assert.equal(await page.locator(".cg-name").count(), 0);
      assert.equal(asks.length, 1);
      assert.deepEqual(calls, [[original, 2], [alias, 2], [circle, 2]]);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test("online directory preserves only official rows and order across four languages", async (t) => {
  const app = await directoryApp(t);
  if (!app) return;
  const { base, browser } = app;
  for (const [locale, entry, online, local] of [
    ["zh-CN", "社团列表", "官网目录", "本地社团"],
    ["zh-TW", "社團列表", "官網目錄", "本地社團"],
    ["ja", "サークル一覧", "公式ウェブサイト目録", "ローカルサークル"],
    ["en", "Circles", "Official website directory", "Local circles"],
  ]) {
    const page = await browser.newPage({
      locale,
      viewport: { width: 340, height: 830 },
      hasTouch: true,
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(4000);
    const calls = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const rows = ["Moon", "Cloud", "Star"].map((name, i) => ({
      webId: String(8100 + i),
      name,
      day: 2,
      space: "ア" + (16 + i) + "a",
      hall: "东1",
      genre: "Games",
      favoriteColor: [2, 0, 3][i],
      menuUrl: i === 2 ? "" : "https://example.org/book",
    }));
    let url = "https://webcatalog.circle.ms/circle/list?day=2&keyword=books";
    let more = true;
    let visible = rows;
    await mockCatalogExtension(page);
    await page.route("**/api/agent/webcatalog", (r) => {
      const { action, query, day } = r.request().postDataJSON();
      if (action === "search") {
        calls.push([query, day]);
        visible = query === "Moon"
          ? [rows[calls.at(-2)?.[0] === "Moon" ? 2 : 1]]
          : rows;
        url =
          "https://webcatalog.circle.ms/circle/list?day=" +
          day +
          "&keyword=" +
          encodeURIComponent(query);
      }
      if (action === "next") {
        calls.push(action);
        more = false;
      }
      return r.fulfill({
        json: {
          status: "ready",
          rows: visible,
          url,
          visibleIds: visible.map((b) => b.webId),
          more,
        },
      });
    });
    const button = (name) =>
      page.getByRole("button", { name, exact: true }).first();
    const summary = page.locator(".dir-summary strong");
    const quick = page.locator(".discovery-filters");
    const chips = page.locator(".dir-chips button");
    const fits = async () =>
      assert.deepEqual(
        await page
          .locator(".directory")
          .evaluate((el) =>
            [
              el,
              ...el.querySelectorAll(
                ".discovery-filters,.dir-summary,.dir-chips,.wc-tabs",
              ),
            ]
              .filter((n) => n.scrollWidth > n.clientWidth + 1)
              .map((n) => n.className),
          ),
        [],
        locale,
      );
    await page.goto(base);
    await button(entry).click();
    assert.equal(await button(online).getAttribute("aria-pressed"), "true");
    const names = page.locator(".cg-name");
    const all = async () => {
      await names.nth(2).waitFor();
      assert.deepEqual(await names.allTextContents(), ["Moon", "Cloud", "Star"]);
      assert.equal(await quick.count(), 0);
      assert.equal(await page.locator(".dir-summary select").count(), 0);
    };
    await all();
    await fits();
    assert.deepEqual(calls, []);
    await page.locator(".wc-end button").click();
    await page.locator(".wc-end button").waitFor({ state: "detached" });
    assert.deepEqual(calls, ["next"]);
    await all();
    await fillSearch(page.locator(".wc-inline input"), "draft", {
      touch: true,
    });
    await chips.filter({ hasText: "Day 2" }).click();
    await chips.filter({ hasText: "draft" }).waitFor();
    await page.locator(".dir-summary button").click();
    // Wait for the remote reset before typing the next draft.
    await page.locator(".wc-inline button.primary[aria-busy=false]").waitFor();
    await all();
    await page.locator(".dir-chips").waitFor({ state: "detached" });
    assert.deepEqual(calls, ["next", ["draft", 0], ["", 0]]);
    assert.equal(await button(local).getAttribute("aria-pressed"), "false");
    await fillSearch(page.locator(".wc-inline input"), "Moon", { touch: true });
    await names.filter({ hasText: "Cloud" }).waitFor();
    assert.deepEqual(await names.allTextContents(), ["Cloud"]);
    assert.deepEqual(calls.at(-1), ["Moon", 0]);
    await page.locator(".wc-inline .primary").click();
    await names.filter({ hasText: "Star" }).waitFor();
    assert.deepEqual(await names.allTextContents(), ["Star"]);
    await fits();
    await page.context().setOffline(true);
    await page.locator(".discovery-search input").waitFor();
    await quick.locator("button").first().click();
    const toggle = page.locator(".wc-tabs .filter-toggle");
    await toggle.click();
    assert.equal(await quick.isVisible(), false);
    assert.equal(await toggle.locator("span").innerText(), "1");
    assert.equal(await page.locator(".discovery-search input").isVisible(), true);
    await fits();
    await toggle.click();
    await page.locator(".dir-summary select").selectOption("name");
    assert.equal(
      await page.locator(".discovery-search input").inputValue(),
      "Moon",
    );
    assert.equal(
      await quick.locator("button").first().getAttribute("aria-pressed"),
      "true",
    );
    await summary.filter({ hasText: /1\s*\/\s*3/ }).waitFor();
    await page.context().setOffline(false);
    await page.locator(".wc-inline input").waitFor();
    assert.equal(await page.locator(".wc-inline input").inputValue(), "Moon");
    await chips.filter({ hasText: "Moon" }).click();
    await all();
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test("booth queries search official placements, keep weekday and side, then return to text", async (t) => {
  const app = await directoryApp(t);
  if (!app) return;
  const page = await app.browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
    viewport: { width: 390, height: 840 },
  });
  page.setDefaultTimeout(7000);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const calls = [];
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", (route) => {
    const { action, day, block, spaces, query } = route
      .request()
      .postDataJSON();
    if (action === "mapCuts") {
      calls.push([day, block, spaces]);
      const rows = ["29a", "29b", "30a"].map((suffix, i) => ({
        day,
        space: block + suffix,
        webId: String(1000 * day + (block === "I" ? 100 : 0) + i),
        name: block + suffix,
      }));
      return route.fulfill({ json: { status: "ready", rows } });
    }
    return route.fulfill({
      json: {
        status: "ready",
        rows: [],
        visibleIds: [],
        url:
          "https://webcatalog.circle.ms/circle/list?keyword=" + (query || ""),
        more: false,
      },
    });
  });
  await page.goto(app.base);
  await button("社团列表").click();
  const input = page.locator(".wc-inline input");
  const submit = async (q) => {
    await input.fill(q);
    await page.locator(".wc-inline .primary").click();
    await page.locator(".wc-inline .primary[aria-busy=false]").waitFor();
  };
  await submit("火 东 i29");
  const cards = page.locator(".cg-open .cg-space");
  await cards.nth(5).waitFor();
  assert.deepEqual(calls, [
    [1, "イ", ["イ29"]],
    [1, "I", ["I29"]],
  ]);
  assert.match(await page.locator(".days .active").innerText(), /Day 1/);
  assert.equal(await input.inputValue(), "东 i29");
  assert.equal(await page.locator(".discovery-filters,.placement-hidden").count(), 0);
  await submit("東イ29b");
  await cards.nth(1).filter({ hasText: "29b" }).waitFor();
  assert.deepEqual(await cards.allTextContents(), [
    "1日目 東1「イ」29a",
    "1日目 東1「イ」29b",
    "1日目 東1「イ」30a",
  ]);
  await page.locator(".days button").filter({ hasText: "全部" }).click();
  await cards.nth(5).waitFor();
  assert.equal(await cards.nth(3).textContent(), "2日目 東1「イ」29a");
  assert.equal(calls.length, 5);
  await submit("水曜日 東イ29a");
  await cards.first().filter({ hasText: "2日目 東1「イ」29a" }).waitFor();
  assert.equal(await cards.count(), 3);
  await submit("火星社");
  await cards.first().waitFor({ state: "detached" });
  assert.equal(calls.length, 6);
});

test("K36a retries failed reads, reuses verified days and focuses the exact map side", async (t) => {
  const app = await directoryApp(t);
  if (!app) return;
  const page = await app.browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
    viewport: { width: 375, height: 780 },
    hasTouch: true,
  });
  page.setDefaultTimeout(7500);
  const calls = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let fail = true;
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", (route) => {
    const { lookup, day, block, spaces } = route.request().postDataJSON();
    if (!lookup)
      return route.fulfill({
        json: {
          status: "ready",
          url: "https://webcatalog.circle.ms/circle/list",
          rows: [],
          visibleIds: [],
        },
      });
    calls.push([day, block, spaces[0]]);
    if (fail) return route.fulfill({ json: { status: "unavailable" } });
    const rows =
      day === 1
        ? []
        : ["a", "b"].map((side, i) => ({
            name: "Example " + day + side,
            webId: String(day * 1000 + i),
            day,
            space: spaces[0] + side,
          }));
    return route.fulfill({ json: { status: "ready", rows } });
  });
  await page.goto(app.base);
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .tap();
  const input = page.locator(".wc-inline input");
  await fillSearch(input, "火 东 K36a", { touch: true });
  await page.locator(".wc-inline .primary").tap();
  const summary = page.locator(".placement-summary");
  await summary.getByText("重试").waitFor();
  assert.deepEqual(calls, [[1, "K", "K36"]]);
  assert.doesNotMatch(await summary.innerText(), /官网未找到/);
  fail = false;
  await summary.getByText("重试").tap();
  await page.locator(".placement-days button").last().waitFor();
  await page.locator(".placement-days button").first().tap();
  assert.deepEqual(
    calls.map((a) => a[0]),
    [1, 1, 2, 3],
  );
  await page.locator(".cg-name").filter({ hasText: "Example 2a" }).waitFor();
  assert.equal(await page.locator(".cg-name").count(), 2);
  assert.equal(await page.locator(".discovery-filters,.placement-hidden").count(), 0);
  assert.equal(await page.locator(".cg-name").count(), 2);
  assert.equal(calls.length, 4);
  await page.locator(".cg-card .cg-locate").first().tap();
  await page
    .locator(".cv-info b")
    .filter({ hasText: "K36a" })
    .first()
    .waitFor();
  assert.match(await page.locator(".days .active").innerText(), /Day 2/);
  await page.locator(".cv-find input").tap();
  await page.locator(".recent-pick").filter({ hasText: "火 东 K36a" }).tap();
  await page.locator(".days .active").filter({ hasText: "Day 1" }).waitFor();
  await page
    .locator(".cv-info b")
    .filter({ hasText: "K36a" })
    .first()
    .waitFor();
  assert.deepEqual(errors, []);
});

test("a late catalog resume cannot overwrite a new address or its selected day", async (t) => {
  const app = await directoryApp(t);
  if (!app) return;
  const page = await app.browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(6500);
  const resumed = Promise.withResolvers(),
    release = Promise.withResolvers();
  const calls = [];
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", async (route) => {
    const { action, day, lookup } = route.request().postDataJSON();
    if (action === "resume") {
      resumed.resolve();
      await release.promise;
    }
    if (lookup) calls.push(day);
    return route
      .fulfill({
        json: {
          status: "ready",
          url: "https://webcatalog.circle.ms/circle/list?day=3&keyword=old",
          rows: lookup
            ? [{ day, webId: String(day + 7000), name: "Test", space: "K36a" }]
            : [],
          visibleIds: [],
        },
      })
      .catch(() => {});
  });
  await page.goto(app.base);
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .click();
  await resumed.promise;
  const input = page.locator(".wc-inline input");
  await input.fill("东 K36a");
  release.resolve();
  await page.locator(".wc-inline .primary").click();
  await page.locator(".cg-open").nth(2).waitFor();
  assert.equal(await input.inputValue(), "东 K36a");
  assert.deepEqual(calls, [1, 2, 3]);
});

test("se 11ab displays split circles as separate cards, joint circles once and unfiltered official rows", async (t) => {
  const app = await directoryApp(t);
  if (!app) return;
  const page = await app.browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
    viewport: { width: 1280, height: 800 },
  });
  page.setDefaultTimeout(6000);
  const calls = [];
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", (route) => {
    const { lookup, day, block, tiles } = route.request().postDataJSON();
    if (!lookup)
      return route.fulfill({
        json: {
          status: "ready",
          url: "https://webcatalog.circle.ms/circle/list",
          rows: [],
          visibleIds: [],
        },
      });
    calls.push([day, block, tiles]);
    if (calls.length === 1)
      return route.fulfill({ json: { status: "unavailable" } });
    const sides = day === 3 && block === "セ" ? ["ab"] : ["a", "b"];
    const rows = sides.map((s, i) => ({
      day,
      webId: String(100 * day + (block === "セ" ? 20 : 10) + i),
      name: block + s,
      space: block + "11" + s,
      mapPreview: true,
    }));
    if (day === 2 && block === "セ")
      rows.push({ day, webId: "999", name: "Unmapped", space: "セ99a" });
    return route.fulfill({ json: { status: "ready", rows } });
  });
  await page.goto(app.base);
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .click();
  await page.locator(".wc-inline input").fill("se 11ab");
  await page.getByRole("button", { name: "重试", exact: true }).waitFor();
  assert.equal(calls.length, 6);
  assert.equal(await page.locator(".cg-open").count(), 10);
  await page.getByRole("button", { name: "重试", exact: true }).click();
  const cards = page.locator(".cg-card");
  await cards.nth(11).waitFor();
  await page.locator(".wc-inline .primary[aria-busy=false]").waitFor();
  assert.equal(calls.length, 12);
  assert.ok(calls.every(([, , tiles]) => tiles === true));
  assert.equal(await page.locator(".cg-double").count(), 1);
  assert.equal(await page.locator(".placement-summary").count(), 0);
  assert.equal(
    await page.locator(".cg-name").filter({ hasText: "Unmapped" }).count(),
    1,
  );
  const hit = cards.filter({ hasText: "2日目 東2「セ」11b" });
  assert.equal(
    await hit
      .locator(".cg-actions")
      .evaluate((n) => getComputedStyle(n).opacity),
    "1",
  );
  await hit.getByRole("button", { name: /在地图定位/ }).click();
  await page
    .locator(".cv-info b")
    .filter({ hasText: "セ11b" })
    .first()
    .waitFor();
  assert.match(await page.locator(".days .active").innerText(), /Day 2/);
});

test("uncached circles load at the live edge, after typing and after clearing a search", async (t) => {
  const app = await directoryApp(t);
  if (!app) return;
  const page = await app.browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1024, height: 780 },
  });
  page.setDefaultTimeout(5500);
  const first = Promise.withResolvers();
  const image = Promise.withResolvers();
  const calls = [];
  const row = (n) => ({
    webId: String(80000 + n),
    day: 1,
    space: "ア" + String(n).padStart(2, "0") + "a",
    name: "Circle " + n,
  });
  const initial = Array.from({ length: 48 }, (_, i) => row(i + 1));
  initial[9].favoriteColor = 2;
  let screen;
  await page.route("**/cut-delay.svg", async (r) => {
    await image.promise;
    await r.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="90"/>',
    });
  });
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", async (r) => {
    const { action, query } = r.request().postDataJSON();
    if (action === "watch") return r.fulfill({ json: screen });
    if (action === "mapCuts")
      return r.fulfill({ json: { status: "ready", rows: [] } });
    calls.push(query ?? action);
    const rows =
      action === "resume"
        ? initial
        : [row(action === "next" ? 49 : query ? 50 : 51)];
    if (action === "resume") {
      await first.promise;
      rows[0].thumbnailUrl = "https://example.org/cut-delay.svg";
    }
    screen = {
      status: "ready",
      url: "https://webcatalog.circle.ms/circle/list?keyword=" + (query || ""),
      rows,
      visibleIds: (action === "resume"
        ? rows.slice(0, 2)
        : action === "next"
          ? [...initial.slice(2), ...rows]
          : rows
      ).map((b) => b.webId),
      more: action === "resume",
    };
    await r.fulfill({ json: screen });
  });
  await page.goto(app.base);
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .click();
  await page.locator(".cg-placeholder").first().waitFor();
  first.resolve();
  const cut = page.locator('.cg-images img[src$="/cut-delay.svg"]');
  await cut.waitFor();
  assert.match(await cut.getAttribute("class"), /cg-loading/);
  assert.equal(
    await cut.evaluate((image) => getComputedStyle(image).animationName),
    "none",
    "unloaded thumbnails must not animate while waiting for the viewport",
  );
  image.resolve();
  await page.locator("img.cg-loading").waitFor({ state: "detached" });
  assert.equal(await page.locator(".cg-placeholder").count(), 0);
  const names = page.locator(".cg-name");
  assert.deepEqual(await names.allTextContents(), ["Circle 1", "Circle 2"]);
  assert.deepEqual(calls, ["resume"]);
  await page.mouse.wheel(0, 120);
  const hit = (n) =>
    page
      .getByText("Circle " + n, { exact: true })
      .first()
      .waitFor();
  await hit(40);
  await page.mouse.wheel(0, 5000);
  await hit(49);
  assert.deepEqual(await names.allTextContents(), [
    ...initial.map((b) => b.name),
    "Circle 49",
  ]);
  const input = page.locator(".wc-inline input");
  await input.fill("first");
  await input.fill("second");
  await hit(50);
  await input.fill("");
  await hit(51);
  assert.deepEqual(await names.allTextContents(), ["Circle 51"]);
  assert.deepEqual(calls, ["resume", "next", "second", ""]);
});

test("cold reopen replays each official screen on demand while resume is pending", async (t) => {
  const app = await directoryApp(t);
  if (!app) return;
  const resume = Promise.withResolvers();
  const release = Promise.withResolvers();
  const rows = [1, 2, 3, 4, 5, 6].map((n) => ({
    webId: String(n),
    name: "Cached " + n,
    day: 1,
    space: "ア0" + n + "a",
    revision: "v" + n,
    favoriteColor: n >= 4 ? 2 : 0,
  }));
  const screens = [
    ["2", "1"],
    ["1", "4", "3"],
    ["3", "5"],
  ];
  const open = async (cold) => {
    const context = await app.persistent();
    let index = 0;
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await mockCatalogExtension(page);
    await page.route("**/api/agent/webcatalog", async (route) => {
      const { action, known } = route.request().postDataJSON();
      if (action === "next") index++;
      if (cold && action === "resume") {
        resume.resolve(known);
        await release.promise;
      }
      await route.fulfill({
        json: {
          status: "ready",
          url: "https://webcatalog.circle.ms/circle/list",
          atStart: index === 0,
          visibleIds: screens[index],
          rows: cold
            ? index === 1
              ? [{ ...rows[3], revision: "changed", favoriteColor: 0 }]
              : []
            : rows,
          more: index < screens.length - 1,
        },
      });
    });
    await page.goto(app.base);
    await page
      .getByRole("button", { name: "社团列表", exact: true })
      .first()
      .click();
    return page;
  };
  for (const cold of [false, true]) {
    const page = await open(cold);
    try {
      const names = page.locator(".cg-name");
      if (cold) {
        const known = await resume.promise;
        assert.equal(known["2"], "v2");
        assert.equal(known["4"], "v4");
        assert.equal(await page.locator(".cg-placeholder").count(), 0);
      }
      const expected = new Set();
      for (const [i, ids] of screens.entries()) {
        if (i && cold) await page.mouse.wheel(0, 900);
        else if (i) await page.locator(".wc-end button").click();
        for (const id of ids) expected.add("Cached " + id);
        await names.nth(expected.size - 1).waitFor();
        assert.deepEqual(await names.allTextContents(), [...expected]);
      }
      if (cold) {
        const heart = page
          .locator(".cg-card")
          .filter({ hasText: "Cached 4" })
          .locator("[aria-pressed]")
          .first();
        assert.equal(await heart.getAttribute("aria-pressed"), "true");
        release.resolve();
        await page
          .locator(".cg-card")
          .filter({ hasText: "Cached 4" })
          .locator('[aria-pressed="false"]')
          .waitFor();
        await page.locator(".wc-end button").waitFor({ state: "detached" });
        assert.deepEqual(await names.allTextContents(), [...expected]);
        assert.equal(await heart.getAttribute("aria-pressed"), "false");
      }
    } finally {
      if (cold) release.resolve();
      await page.context().close();
    }
  }
});

test("date switches isolate cached screens and survive a blank official viewport", async (t) => {
  const app = await directoryApp(t);
  if (!app) return;
  const page = await app.browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(6500);
  const row = (day, n) => ({
    webId: String(day * 100 + n),
    name: "D" + day + "-" + n,
    space: "ア0" + n + "a",
    day,
    favoriteColor: n === 3 ? 1 : 0,
  });
  const first = (day) => ({
    status: "ready",
    url: "https://webcatalog.circle.ms/circle/list?day=" + day + "&view=web",
    rows: [row(day, 1), row(day, 2), row(day, 3)],
    visibleIds: [row(day, 1).webId],
    atStart: true,
    more: true,
  });
  let current = first(1);
  const second = Promise.withResolvers();
  const back = Promise.withResolvers();
  let blank = false;
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", async (route) => {
    const { action, day } = route.request().postDataJSON();
    if (action === "next") {
      current = {
        ...current,
        atStart: false,
        visibleIds: ["101", "102"],
        more: false,
      };
    }
    if (action === "search") {
      await (day === 2 ? second : back).promise;
      current = first(day);
      blank = true;
    }
    const result = blank
      ? {
          ...current,
          status: "empty",
          message: "当前屏幕没有社团",
          rows: [],
          visibleIds: [],
          more: false,
        }
      : current;
    await route.fulfill({ json: result });
  });
  const names = page.locator(".cg-name");
  const dayButton = (day) =>
    page.locator(".days button").filter({ hasText: "Day " + day });
  const ready = () =>
    page.locator(".wc-inline button.primary[aria-busy=false]").waitFor();
  await page.goto(app.base);
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .click();
  await names.first().waitFor();
  await page.locator(".wc-end button").click();
  await names.nth(1).waitFor();
  assert.deepEqual(await names.allTextContents(), ["D1-1", "D1-2"]);
  await dayButton(2).click();
  try {
    assert.deepEqual(await names.allTextContents(), []);
    assert.match(
      await page.locator(".days button.active").innerText(),
      /Day 2/,
    );
  } finally {
    second.resolve();
  }
  await ready();
  assert.equal(await page.getByText(/当前屏幕没有社团|本屏无匹配|已无匹配/).count(), 0);
  await page.locator(".wc-status button").filter({ hasText: "重试" }).waitFor();
  await page.reload();
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .click();
  await page.locator(".wc-status button").filter({ hasText: "重试" }).waitFor();
  assert.match(await page.locator(".days button.active").innerText(), /Day 2/);
  assert.deepEqual(await names.allTextContents(), []);
  blank = false;
  await names.first().waitFor();
  assert.deepEqual(await names.allTextContents(), ["D2-1"]);
  await dayButton(1).click();
  try {
    assert.deepEqual(await names.allTextContents(), ["D1-1"]);
    assert.equal(await page.locator(".cg-placeholder").count(), 0);
    await page.locator(".wc-end button").click();
    assert.deepEqual(await names.allTextContents(), ["D1-1", "D1-2"]);
  } finally {
    back.resolve();
  }
  await ready();
  assert.deepEqual(await names.allTextContents(), ["D1-1", "D1-2"]);
  assert.equal(await page.getByText(/当前屏幕没有社团|本屏无匹配|已无匹配/).count(), 0);
  await page
    .locator(".wc-status")
    .filter({ hasText: "正在显示缓存" })
    .waitFor();
  blank = false;
  await page
    .locator(".wc-status")
    .filter({ hasText: "正在显示缓存" })
    .waitFor({ state: "detached" });
  await page.locator(".wc-end button").waitFor({ state: "detached" });
  assert.deepEqual(await names.allTextContents(), ["D1-1", "D1-2"]);
});

test("slow resume, search and pagination never lock navigation or displace newer results", async (t) => {
  const app = await directoryApp(t);
  if (!app) return;
  const page = await app.browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(4500);
  const calls = [];
  const release = Promise.withResolvers();
  const resume = Promise.withResolvers(),
    next = Promise.withResolvers(),
    search = Promise.withResolvers();
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", async (route) => {
    const { action, query, day } = route.request().postDataJSON();
    // When rendering takes longer than the visible-cut debounce, the
    // image reader independently asks for the one missing booth picture.
    if (action === "mapCuts") {
      assert.deepEqual(route.request().postDataJSON().spaces, ["ア01"]);
      return route.fulfill({ json: { status: "ready", rows: [] } });
    }
    if (action === "watch")
      return route.fulfill({ json: { status: "idle", rows: [] } });
    calls.push([action, query, day]);
    const stall =
      action === "resume"
        ? resume
        : action === "next"
          ? next
          : day === 2
            ? search
            : null;
    if (stall) {
      stall.resolve();
      await release.promise;
    }
    const selected = day || 1;
    const url = new URL("https://webcatalog.circle.ms/circle/list");
    if (day) url.searchParams.set("day", day);
    if (query) url.searchParams.set("keyword", query);
    const id = String(100 + calls.length + (stall ? 200 : 0));
    await route
      .fulfill({
        json: {
          status: "ready",
          url: url.href,
          rows: [
            {
              webId: id,
              name: stall ? "Obsolete" : query || "Day" + day,
              day: selected,
              space: "ア01a",
            },
          ],
          visibleIds: [id],
          more: !!day,
          atStart: action !== "next",
        },
      })
      .catch(() => {});
  });
  try {
    await page.goto(app.base);
    await page
      .getByRole("button", { name: "社团列表", exact: true })
      .first()
      .click();
    const day = (n) =>
      page.locator(".days button").filter({ hasText: "Day " + n });
    const submit = page.locator(".wc-inline .primary");
    const names = page.locator(".cg-name");
    await resume.promise;
    assert.equal(await day(2).isEnabled(), true);
    assert.equal(await submit.isEnabled(), true);
    await day(2).click();
    await search.promise;
    assert.equal(await day(3).isEnabled(), true);
    await day(3).click();
    await names.filter({ hasText: "Day3" }).waitFor();
    await page.locator(".wc-end button").click();
    await next.promise;
    assert.equal(await submit.isEnabled(), true);
    assert.equal(await page.locator(".dir-summary button").isEnabled(), true);
    await page.locator(".dir-chips button").click();
    await names.filter({ hasText: "Day0" }).waitFor();
    release.resolve();
    await page.locator(".wc-inline input").fill("Final");
    await submit.click();
    await names.filter({ hasText: "Final" }).waitFor();
    assert.deepEqual(await names.allTextContents(), ["Final"]);
    assert.deepEqual(
      calls.map((c) => c[0]),
      ["resume", "search", "search", "next", "search", "search"],
    );
  } finally {
    release.resolve();
  }
});

test("オ08b overrides directory filters and finds the requested half on another day", async (t) => {
  const app = await directoryApp(t);
  if (!app) return;
  const page = await app.browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(5000);
  await mockCatalogExtension(page);
  const reads = [];
  await page.route("**/api/agent/webcatalog", (route) => {
    const { action, day, block, spaces, query, directoryFilters } = route
      .request()
      .postDataJSON();
    if (action === "mapCuts") {
      reads.push([day, block, spaces]);
      const space = ["", "オ08a", "オ08ab", "オ09b"][day];
      const rows = [{ day, space, name: space, webId: String(8100 + day) }];
      return route.fulfill({ json: { status: "ready", rows } });
    }
    const url = new URL("https://webcatalog.circle.ms/circle/list");
    if (day) url.searchParams.set("day", day);
    if (directoryFilters?.area)
      url.searchParams.set("area", directoryFilters.area);
    if (query) url.searchParams.set("keyword", query);
    return route.fulfill({
      json: {
        status: "ready",
        url: url.href,
        rows: [],
        visibleIds: [],
        more: false,
      },
    });
  });
  await page.goto(app.base);
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .click();
  await page.locator(".days button").filter({ hasText: "Day 1" }).click();
  const west = page.locator(".dir-venues button").filter({ hasText: "西" });
  await west.click();
  await page
    .locator(".dir-venues button[aria-pressed=true]")
    .filter({ hasText: "西" })
    .waitFor();
  await page.locator(".wc-inline input").fill("オ08b");
  await page.locator(".wc-inline .primary").click();
  await page.locator(".wc-inline .primary[aria-busy=false]").waitFor();
  assert.deepEqual(
    reads,
    [1, 2, 3].map((day) => [day, "オ", ["オ08"]]),
  );
  const dates = page.locator(".placement-days button");
  assert.deepEqual(await dates.allTextContents(), ["Day 2"]);
  await dates.click();
  await page.locator(".cg-name").filter({ hasText: "オ08ab" }).waitFor();
  assert.equal(reads.length, 3);
});
