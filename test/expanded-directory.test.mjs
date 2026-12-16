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
  let browser;
  if (chromium)
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, headless: true });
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
  return { base, browser };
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
        .filter({ hasText: "当前屏幕没有社团" })
        .waitFor();
      assert.deepEqual(calls, [[original, 2]]);
      assert.equal(asks.length, 0);
    }
    assert.equal(await input.inputValue(), original);
    if (enabled) {
      await input.fill(circle);
      await page
        .locator(".cg-name")
        .filter({ hasText: circle })
        .first()
        .waitFor();
      assert.equal(asks.length, 1);
      assert.equal(calls.length, 2);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test("one directory filters loaded rows, clears conditions and previews local matches in four languages", async (t) => {
  const app = await directoryApp(t);
  if (!app) return;
  const { base, browser } = app;
  for (const [locale, entry, online, local] of [
    ["zh-CN", "社团列表", "官网目录", "本地社团"],
    ["zh-TW", "社團列表", "官網目錄", "本地社團"],
    ["ja", "サークル一覧", "公式ウェブサイト目録", "ローカルサークル"],
    ["en", "Circles", "Official website directory", "Local circle"],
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
    await page.route("**/api/agent/webcatalog", (r) => {
      const { action, query, day } = r.request().postDataJSON();
      if (action === "search") {
        calls.push([query, day]);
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
          rows,
          url,
          visibleIds: rows.map((b) => b.webId),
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
    await page.locator("nav .more-pages").click();
    await button(entry).click();
    assert.equal(await button(online).count(), 0);
    await summary.filter({ hasText: /3\s*\/\s*3/ }).waitFor();
    await quick.locator("button").first().click();
    await quick.locator("button").last().click();
    const hall = await quick
      .locator("select")
      .first()
      .locator("option")
      .nth(1)
      .getAttribute("value");
    await quick.locator("select").first().selectOption(hall);
    await summary.filter({ hasText: /1\s*\/\s*3/ }).waitFor();
    assert.equal(await page.locator(".cg-name").first().innerText(), "Moon");
    await fits();
    assert.deepEqual(calls, []);
    await quick.locator("select").last().selectOption("3");
    await summary.filter({ hasText: /0\s*\/\s*3/ }).waitFor();
    await page.locator(".wc-end button").click();
    await page.locator(".wc-end button").waitFor({ state: "detached" });
    assert.deepEqual(calls, ["next"]);
    await quick.locator("select").last().selectOption("0");
    await fillSearch(page.locator(".wc-inline input"), "draft", {
      touch: true,
    });
    await chips.filter({ hasText: "Day 2" }).click();
    await chips.filter({ hasText: "draft" }).waitFor();
    await page.locator(".dir-summary button").click();
    // Clear removes the chips and exposes all cached rows immediately. Wait
    // for the remote reset and workspace reload before typing the next draft.
    await page.locator(".wc-inline button.primary:enabled").waitFor();
    await summary.filter({ hasText: /3\s*\/\s*3/ }).waitFor();
    await page.locator(".dir-chips").waitFor({ state: "detached" });
    assert.deepEqual(calls, ["next", ["draft", 0], ["", 0]]);
    assert.equal(
      await page.locator(".wc-tabs button").filter({ hasText: local }).count(),
      0,
    );
    await fillSearch(page.locator(".wc-inline input"), "Moon", { touch: true });
    await summary.filter({ hasText: /1\s*\/\s*3/ }).waitFor();
    await fits();
    await quick.locator("button").first().click();
    await page.context().setOffline(true);
    await page.locator(".discovery-search input").waitFor();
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
    await summary.filter({ hasText: /3\s*\/\s*3/ }).waitFor();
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
  await page.locator("nav .more-pages").click();
  await button("社团列表").click();
  const input = page.locator(".wc-inline input");
  const submit = async (q) => {
    await input.fill(q);
    await page.locator(".wc-inline .primary").click();
    await page.locator(".wc-inline .primary:enabled").waitFor();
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
  await page.locator(".discovery-filters button").first().click();
  await page.locator(".placement-hidden").waitFor();
  await submit("東イ29b");
  await cards.first().filter({ hasText: "29b" }).waitFor();
  assert.deepEqual(await cards.allTextContents(), [
    "1日目 東1「イ」29b",
    "1日目 東1「イ」29a",
    "1日目 東1「イ」30a",
  ]);
  await page.locator(".days button").filter({ hasText: "全部" }).click();
  await cards.nth(5).waitFor();
  assert.equal(await cards.nth(3).textContent(), "2日目 東1「イ」29b");
  assert.equal(calls.length, 5);
  await submit("水曜日 東イ29a");
  await cards.first().filter({ hasText: "2日目 東1「イ」29a" }).waitFor();
  assert.equal(await cards.count(), 3);
  await submit("火星社");
  await cards.first().waitFor({ state: "detached" });
  assert.equal(calls.length, 6);
});

test("K36a diagnoses hidden results and failed reads, reuses verified days and focuses the exact map side", async (t) => {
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
  await page.locator("nav .more-pages").tap();
  await page
    .getByRole("button", { name: "社团列表", exact: true })
    .first()
    .tap();
  const input = page.locator(".wc-inline input");
  await input.fill("火 东 K36a");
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
  await page.locator(".discovery-filters button").first().tap();
  await summary.getByText("显示全部匹配").tap();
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
  await page.locator(".wc-inline .primary").click();
  const cards = page.locator(".cg-card");
  await cards.nth(11).waitFor();
  assert.equal(calls.length, 6);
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
