import { mockCatalogExtension } from "./catalog-extension-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.mjs";

import { readFileSync } from "node:fs";
test("empty chat searches Circle by day, then saves and revokes automatic starred cut access", async (t) => {
  if (!existsSync(new URL("../dist/index.html", import.meta.url)))
    return t.skip("Run npm run build first");
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium) {
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, headless: true });
        break;
      } catch {}
    }
  }
  if (!browser) return t.skip("Chrome / Chromium unavailable");

  const dir = await mkdtemp(join(tmpdir(), "cmcomp-chat-ui-"));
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
  const errors = [];
  const page = await browser.newPage({
    viewport: { width: 390, height: 865 },
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => errors.push(e.message));
  const img =
    "data:image/png;base64," +
    readFileSync(new URL("../public/icon-180.png", import.meta.url)).toString(
      "base64",
    );
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const phase = page.locator(".ac-progress [role=status]");
  const asks = [],
    searches = [];
  const query = "ブルアカ";
  const circle = "Snow Garden";
  const profileGate = Promise.withResolvers();
  let profileReads = 0;
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", async (route) => {
    const body = route.request().postDataJSON();
    if (body.directory) {
      return route.fulfill({
        json: {
          status: "ready",
          url: "https://webcatalog.circle.ms/circle/list?day=1&keyword=Personal",
          visibleIds: ["8801"],
          rows: [{ webId: "8801", name: "Personal", day: 1, space: "ア01a", images: [img, img] }],
          more: false,
        },
      });
    }
    if (!searches.length)
      await phase.filter({ hasText: "正在核对 Circle.ms…" }).waitFor();
    // Opening a card reads its public profile independently of model searches.
    if (body.action === "mapCuts" && body.profileId) {
      profileReads++;
      await profileGate.promise;
      return route.fulfill({
        json: {
          status: "ready",
          rows: [
            {
              webId: body.profileId,
              author: "New Author",
              day: body.day,
              space: "ア16ab",
              socialUrls: ["https://x.com/sample_" + body.profileId],
            },
          ],
        },
      });
    }
    // Detail artwork revalidation is not an assistant search.
    if (body.action === "mapCuts" && body.detailCut) {
      assert.equal(body.chat, undefined);
      return route.fulfill({ json: { status: "ready", rows: [] } });
    }
    searches.push(body);
    const visibleIds =
      body.query === "Samples"
        ? Array.from({ length: 5 }, (_, i) => String(10001 + i))
        : ["9901"];
    return route.fulfill({
      json: {
        status: "ready",
        url:
          "https://webcatalog.circle.ms/circle/list?day=2&keyword=" +
          encodeURIComponent(query),
        rows:
          body.query === "Samples"
            ? visibleIds.map((webId, i) => ({
                webId,
                name: "Sample " + i,
                day: 2,
                space: "ア1" + i + "a",
                images: [img],
              }))
            : [
                {
                  webId: "9901",
                  name: circle,
                  day: 2,
                  space: "ア16ab",
                  favoriteColor: 2,
                  images: [img, img],
                },
              ],
        visibleIds,
        more: true,
      },
    });
  });
  await page.route("**/api/agent/chat", async (route) => {
    if (!asks.length) {
      await phase.filter({ hasText: "思考中…" }).waitFor();
      await page
        .locator(".ac-progress time")
        .filter({ hasText: /0:0[1-9]/ })
        .waitFor();
    }
    const request = route.request().postDataJSON();
    asks.push(request);
    const n = asks.length;
    const tool = (name, args) => ({
      role: "assistant",
      content: "INTERMEDIATE",
      tool_calls: [
        {
          id: "q" + n,
          type: "function",
          function: { name, arguments: JSON.stringify(args) },
        },
      ],
    });
    let message;
    if (n === 15) message = tool("web_search", { query: "Spring" });
    else if (n === 16)
      message = tool("web_catalog", { query: "Missing", day: 2 });
    else if (n === 17)
      message = {
        role: "assistant",
        content:
          "这两家都画春景，第二家还要核对摊位。\n1. **Spring Artist**（2日目 東1ア16ab）春日花园插画，适合喜欢淡彩的人。\n2. **Missing** 旧作以水彩为主，新刊待核实。",
      };
    else if (n === 1 || n === 6)
      message = tool("web_catalog", { query, day: 2 });
    else if (n === 7)
      message = {
        role: "assistant",
        content: "OK7 推荐 " + circle + "。[[cards:none]]",
      };
    else if (n === 9)
      message = tool("web_search", { query: "C109 Winter book" });
    else if (n === 10) message = tool("web_search", { query: "Winter book" });
    else if (n === 13)
      message = tool("web_catalog", { query: "Samples", marked: false });
    else if (n === 14)
      message = { role: "assistant", content: "五家推荐\n1. **Sample 0（仅往届）** " + "适合喜欢淡彩插画的读者。".repeat(12) + "新刊仍未确认。\n番外社团：仅有油画。\n[[cards:1,2,3,4,5]]" };
    else if (n === 11) message = tool("web_catalog", { query: circle, day: 2 });
    else
      message = {
        role: "assistant",
        content:
          "<think>HIDDEN</think>OK" +
          n +
          (n === 2 ? " " + circle : n >= 8 ? " [[cards:1]]" : ""),
      };
    return route.fulfill({ json: { message } });
  });
  await page.goto(base);
  const launcher = page.locator(".ac-launch");
  await launcher.waitFor();
  assert.equal(await page.locator("header .chat-open").count(), 0);
  const start = await launcher.boundingBox();
  const lastTab = await page.locator(".bar nav button").last().boundingBox();
  assert.equal(start.width, 44);
  assert.ok(start.x >= lastTab.x + lastTab.width);
  assert.ok(start.y >= lastTab.y && start.y + start.height <= 865);
  assert.ok(start.x + start.width <= 390);
  await page.mouse.move(start.x + 24, start.y + 24);
  await page.mouse.down();
  await page.mouse.move(start.x - 70, start.y - 90, { steps: 6 });
  await page.mouse.up();
  const moved = await launcher.boundingBox();
  assert.ok(moved.x < start.x - 60 && moved.y < start.y - 90);
  await launcher.click();
  await button("收起助手").click();
  await page.locator(".ac-mini").waitFor();
  assert.deepEqual(await launcher.boundingBox(), moved);
  await launcher.click();
  await button("关闭助手").click();
  await page.setViewportSize({ width: 1280, height: 820 });
  assert.ok((await launcher.boundingBox()).width > 90);
  await page.setViewportSize({ width: 390, height: 865 });
  await button("本地设置").click();
  const permission = page.getByRole("checkbox", {
    name: "允许助手读取星标社团头图",
  });
  assert.equal(await permission.isChecked(), false);
  await page.getByLabel("接口地址", { exact: true }).fill(base + "/v1");
  await page.route("**/api/agent/models", (route) => {
    assert.deepEqual(route.request().postDataJSON(), { base: base + "/v1" });
    return route.fulfill({
      json: {
        models: [
          { id: "fixture", name: "Qwen Test" },
          { id: "second", name: "GLM Test" },
        ],
      },
    });
  });
  await button("获取模型列表").click();
  await page.getByLabel("筛选模型").fill("qWen");
  const picker = page.getByLabel("选择模型");
  assert.equal(await picker.locator("option").count(), 2);
  await picker.selectOption("fixture");
  assert.equal(
    await page.getByLabel("模型名称", { exact: true }).inputValue(),
    "fixture",
  );
  await page.getByPlaceholder("本机免密服务可留空").fill("changed");
  await picker.waitFor({ state: "detached" });
  await page.getByPlaceholder("本机免密服务可留空").fill("");
  await button("保存并打开品书助手").click();
  await page.getByText("当前接口未启用联网搜索", { exact: true }).waitFor();
  await page.setViewportSize({ width: 1280, height: 820 });
  const draft = page.getByLabel("向品书助手提问");
  await draft.fill("unsent draft");
  await page.locator(".bar .brand").click();
  await page.locator(".ac-mini").click();
  assert.equal(await draft.inputValue(), "unsent draft");
  await draft.fill("");
  await page.setViewportSize({ width: 390, height: 865 });
  await button("收起助手").click();
  await button("社团列表").click();
  const userInput = page.locator(".wc-inline input");
  await page.waitForFunction(() => document.querySelector(".wc-inline input")?.value === "Personal");
  const userScreen = () => page.evaluate(() => sessionStorage["cmcomp.lastScreen"]);
  const beforeSearch = await userScreen();
  await page.locator(".ac-mini").click();
  await button("在 Circle 搜索第二天的蔚蓝档案社团").click();
  await page.getByText("OK2 " + circle, { exact: true }).waitFor();
  await phase.waitFor({ state: "detached" });
  assert.doesNotMatch(
    await page.locator(".ac-panel").innerText(),
    /HIDDEN|INTERMEDIATE|读取官网目录/,
  );
  assert.equal(await page.locator(".ac-result").count(), 1);
  assert.equal(searches.length, 1, JSON.stringify(searches));
  assert.equal(searches[0].chat, true);
  assert.equal(await userInput.inputValue(), "Personal");
  assert.equal(await userScreen(), beforeSearch);
  assert.match(await page.locator(".days button.active").innerText(), /Day 1/);
  assert.deepEqual(
    [searches[0].action, searches[0].query, searches[0].day],
    ["search", query, 2],
  );
  assert.equal(await page.locator(".ac-card img").count(), 2);
  assert.doesNotMatch(JSON.stringify(asks), /base64/);
  await page.locator(".ac-open").click();
  const detail = page.locator("dialog[open] .detail");
  const updating = detail.getByRole("status");
  await updating.waitFor();
  assert.equal(await updating.innerText(), "正在更新");
  assert.equal(await detail.locator("h3").innerText(), circle);
  profileGate.resolve();
  await updating.waitFor({ state: "hidden" });
  await page
    .locator("dialog[open]")
    .getByText(/New Author/)
    .waitFor();
  await page
    .locator('dialog[open] a[href="https://x.com/sample_9901"]')
    .waitFor();
  assert.equal(
    await page.locator("dialog[open] h3").first().innerText(),
    circle,
  );
  await page.locator('dialog[open] button[aria-label="关闭"]').first().click();
  await page.locator(".ac-open").click();
  await page
    .locator("dialog[open]")
    .getByText(/New Author/)
    .waitFor();
  assert.equal(await updating.count(), 0);
  assert.equal(profileReads, 1);
  await page.locator('dialog[open] button[aria-label="关闭"]').first().click();
  await button("清空对话").click();
  await button("偏好推荐").click();
  await page.getByText("OK3").waitFor();
  assert.match(asks[2].messages.at(-1).content, /Snow Garden/);
  assert.doesNotMatch(JSON.stringify(asks[2]), /base64|blob:|9901|ア16/);
  await button("模型设置").click();
  await permission.check();
  await button("保存并打开品书助手").click();
  await button("偏好推荐").click();
  await page.getByText("OK4").waitFor();
  assert.equal(
    asks[3].messages.at(-1).content.filter((p) => p.type === "image_url")
      .length,
    2,
  );
  await page.reload();
  await button("本地设置").click();
  assert.equal(await permission.isChecked(), true);
  await permission.uncheck();
  await button("保存并打开品书助手").click();
  await button("偏好推荐").click();
  await page.getByText("OK5").waitFor();
  assert.doesNotMatch(JSON.stringify(asks[4]), /base64|blob:/);
  // Ask again after a directory search. The follow-up refers to a
  // card by number only and must still open the cached booth.
  await button("清空对话").click();
  await button("在 Circle 搜索第二天的蔚蓝档案社团").click();
  await page.getByText("OK7 推荐 " + circle + "。", { exact: true }).waitFor();
  await page.getByLabel("向品书助手提问").fill("刚才那家呢？");
  await button("发送问题").click();
  await page.getByText("OK8", { exact: true }).waitFor();
  assert.equal(await page.locator(".ac-card").count(), 2);
  assert.equal(searches.length, 2);
  assert.doesNotMatch(await page.locator(".ac-panel").innerText(), /\[\[cards/);
  await page.locator(".ac-open").last().click();
  assert.equal(
    await page.locator("dialog[open] h3").first().innerText(),
    circle,
  );
  await page.locator('dialog[open] button[aria-label="关闭"]').first().click();
  await button("模型设置").click();
  await page
    .getByLabel("接口地址", { exact: true })
    .fill("https://ollama.com/v1");
  await page.getByPlaceholder("本机免密服务可留空").fill("fixture-key");
  await page.route("**/api/agent/websearch", (route) =>
    route.fulfill({
      json: {
        results:
          route.request().postDataJSON().query === "Spring"
            ? [
                {
                  title: "C109 Spring Artist",
                  snippet: "2日目 東1ア16ab",
                  url: "https://example.org/spring",
                },
                {
                  title: "Missing",
                  snippet: "Other",
                  url: "https://example.org/missing",
                },
              ]
            : route.request().postDataJSON().query.startsWith("C109")
              ? [
                  {
                    title: "Weather",
                    snippet: "Snow forecast",
                    url: "https://example.org/weather",
                  },
                ]
              : [
                  {
                    title: "C108 Snow Garden",
                    snippet: "Winter book",
                    url: "https://example.org/past",
                  },
                ],
      },
    }),
  );
  await button("保存并打开品书助手").click();
  await page.getByLabel("向品书助手提问").fill("帮我找冬日主题的本子");
  await button("发送问题").click();
  const evidence = page.locator(".ac-evidence");
  await evidence.waitFor();
  assert.equal(
    JSON.parse(asks[11].messages.at(-1).content).results[0].crossCheck.source,
    2,
  );
  assert.match(await evidence.innerText(), /往届资料 C108/);
  assert.equal(
    await evidence.locator("a").getAttribute("href"),
    "https://example.org/past",
  );
  assert.equal(
    JSON.parse(asks[11].messages.at(-1).content).results[0].crossCheck.status,
    "past",
  );
  assert.ok(
    await page
      .locator(".ac-card")
      .last()
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await button("清空对话").click();
  await page.getByLabel("向品书助手提问").fill("推荐五个没收藏的社团");
  await button("发送问题").click();
  await page.getByText("五家推荐", { exact: true }).waitFor();
  const review = page.locator("details.ac-note");
  assert.equal(await review.locator("p").isVisible(), false);
  await review.locator("summary").click();
  assert.match(await review.innerText(), /仅往届[\s\S]*新刊仍未确认。/);
  assert.doesNotMatch(await review.innerText(), /番外社团/);
  const unmatched = page.locator(".ac-unmatched");
  assert.match(await unmatched.innerText(), /番外社团：仅有油画。/);
  assert.equal(await unmatched.locator("button, a").count(), 0);
  await page.locator(".ac-original summary").click();
  assert.match(await page.locator(".ac-original p").innerText(), /\*\*Sample 0（仅往届）\*\*[\s\S]*番外社团：仅有油画。/);
  await review.locator("summary").click();
  assert.equal(await review.locator("p").isVisible(), false);
  assert.deepEqual(
    await page
      .locator(".ac-open")
      .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label"))),
    Array.from({ length: 5 }, (_, i) => "查看摊位详情 · Sample " + i),
  );
  await button("清空对话").click();
  await page.getByLabel("向品书助手提问").fill("推荐春日主题的社团");
  await button("发送问题").click();
  await page.locator(".ac-lead").waitFor();
  assert.equal(await page.locator(".ac-assistant").innerText(), "这两家都画春景，第二家还要核对摊位。");
  assert.match(await page.locator(".ac-card .ac-note").innerText(), /春日花园插画/);
  assert.equal(await page.locator(".ac-lead .ac-note").innerText(), "旧作以水彩为主，新刊待核实。");
  assert.doesNotMatch(await page.locator(".ac-scroll").innerText(), /\*\*|\[\[cards/);
  assert.equal(await page.locator(".ac-lead strong").innerText(), "Missing");
  assert.equal(
    await page.locator(".ac-lead a").getAttribute("href"),
    "https://example.org/missing",
  );
  assert.equal(await page.locator(".ac-lead button").count(), 1);
  assert.match(
    await page.locator(".ac-evidence").innerText(),
    /日期与摊位吻合，名称不同/,
  );
  assert.equal(
    await page.locator(".ac-card .ac-open strong").innerText(),
    circle,
  );
  assert.equal(
    await page
      .locator(".ac-lead")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
    true,
  );
  assert.ok(
    searches
      .filter((r) => r.action === "search")
      .every((r) => !Object.keys(r.known || {}).length),
  );
  // Hold Circle's write open. The editor, dialog and the rest of the app
  // must remain usable while the next local revision is being saved.
  const gate = Promise.withResolvers(),
    writes = [];
  await page.route("**/api/agent/webcatalog", async (route) => {
    const data = route.request().postDataJSON();
    if (data.action !== "favorite") return route.fallback();
    writes.push(data);
    if (writes.length === 1) await gate.promise;
    if (writes.length === 2)
      return route.fulfill({
        status: 503,
        json: { error: "temporarily unavailable" },
      });
    return route.fulfill({
      json: {
        webId: data.webId,
        marked: true,
        color: data.color ?? 8,
        circleNote: data.circleNote,
      },
    });
  });
  const edit = async () => {
    await page.locator(".ac-open").click();
    await page.locator("dialog .edit-circle").click();
    return page.locator('dialog textarea[name="circleNote"]');
  };
  const submit = async (note, color) => {
    await (await edit()).fill(note);
    await button("收藏色 " + color).click();
    await page.locator('dialog button[type="submit"].primary').click();
  };
  const status = page.locator(".favorite-status");
  try {
    await submit("first", 5);
    await status.waitFor();
    assert.match(await status.innerText(), /正在同步/);
    const memo = await edit();
    assert.equal(await memo.inputValue(), "first");
    assert.equal(await button("收藏色 5").getAttribute("aria-pressed"), "true");
    await memo.fill("second");
    await button("收藏色 8").click();
    await page.locator('dialog button[type="submit"].primary').click();
    const latest = await edit();
    assert.equal(await latest.inputValue(), "second");
    await page
      .locator('dialog[open] button[aria-label="关闭"]')
      .first()
      .click();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].inspect, undefined);
  } finally {
    gate.resolve();
  }
  await status.getByText("重试").waitFor();
  assert.equal(writes.length, 2);
  await edit();
  assert.equal(
    await page.locator('dialog textarea[name="circleNote"]').inputValue(),
    "second",
  );
  await page.locator('dialog[open] button[aria-label="关闭"]').first().click();
  await page.locator(".ac-open").click();
  await page.locator("dialog .favorite-status").getByText("重试").click();
  await status.waitFor({ state: "hidden" });
  assert.deepEqual(
    writes.map((r) => [r.color, r.circleNote]),
    [
      [5, "first"],
      [8, "second"],
      [8, "second"],
    ],
  );
  // Saving without a network must not require the Circle login dialog.
  await page.context().setOffline(true);
  await page.locator(".offline-banner").waitFor();
  await page.locator("dialog .edit-circle").click();
  await page.locator('dialog textarea[name="circleNote"]').fill("offline");
  await page.locator('dialog button[type="submit"].primary').click();
  await status.getByText(/连接后同步/).waitFor();
  assert.equal(writes.length, 3);
  await page.context().setOffline(false);
  await status.waitFor({ state: "hidden" });
  assert.equal(writes.length, 4);
  assert.equal(writes.at(-1).circleNote, "offline");
  assert.equal(writes.at(-1).color, undefined);
  assert.deepEqual(errors, []);
});
