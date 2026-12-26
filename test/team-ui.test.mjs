import { mockCatalogExtension } from "./catalog-extension-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.mjs";

const button = (page, name) =>
  page.getByRole("button", { name, exact: true }).first();
const click = (page, name) => button(page, name).click();
const visible = (page, text, timeout) =>
  page.getByText(text, { exact: true }).first().waitFor({ timeout });

async function setup(t) {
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

  const dir = await mkdtemp(join(tmpdir(), "cmcomp-team-ui-"));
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
  async function member(width, locale = "zh-CN") {
    const page = await browser.newPage({
      viewport: { width, height: 850 },
      serviceWorkers: "block",
      locale,
      hasTouch: true,
      isMobile: width < 600,
    });
    page.setDefaultTimeout(7000);
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => dialog.accept());
    await page.route(
      (url) => url.origin !== base,
      (route) => route.abort(),
    );
    return page;
  }

  async function api(path, token, data) {
    const response = await fetch(base + "/api/" + path, {
      method: data ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw Error(await response.text());
    return response.json();
  }
  const { token } = await api("teams", "", {
    name: "Test",
    nickname: "甲",
    event: "C109",
  });
  const snapshot = () => api("team", token);
  const { code } = await snapshot();
  return { app, api, base, member, token, snapshot, code, errors };
}

test("手机邀请入队、跨成员推送、离线重连、同步个人需求和退出", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { app, api, base, member, token, snapshot, code, errors } = context;
  const { id } = await api("booths", token, {
    day: 1,
    hall: "西3·4",
    name: "Demo Booth",
    space: "1111",
  });
  await api("items", token, {
    name: "第一项",
    price: 500,
    quantity: 1,
    boothId: id,
  });

  // Independent storage and network conditions for each member. Neither signs into Circle.
  const host = await member(1280);
  await host.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = key;
  }, token);
  await host.goto(base);
  await click(host, "队伍列表");
  await visible(host, "第一项");
  const guest = await member(390);
  await mockCatalogExtension(guest);
  await guest.route("**/api/agent/webcatalog", (route) =>
    route.fulfill({ json: { status: "empty", rows: [] } }),
  );
  const writes = [];
  app.on("request", (request) => {
    if (request.method !== "GET")
      writes.push(request.method + " " + request.url);
  });
  await guest.goto(
    base + "/?join=" + code + "&server=" + encodeURIComponent(base),
  );
  await guest.locator("[name=nickname]").fill("乙");
  await guest.locator("dialog button[type=submit]").click();
  await visible(guest, "第一项");
  assert.equal((await snapshot()).members.length, 2);
  await click(host, "在排");
  // Must update before the polling fallback.
  await visible(guest, /修改人 甲/, 3500);

  const phases = guest.locator(".team-phases");
  const query = guest.locator(".team-filters input");
  const clear = guest.locator(".team-filters .team-clear");
  assert.equal(await clear.count(), 0);
  await query.fill("第一项");
  await visible(guest, "第一项");
  await clear.tap();
  assert.equal(await query.inputValue(), "");
  assert.equal(await clear.count(), 0);
  await query.fill("第一项");
  await phases.getByRole("button", { name: /在排.*1/ }).click();
  await click(guest, "摊位地图");
  await click(guest, "队伍列表");
  assert.equal(await query.inputValue(), "第一项");
  await phases
    .locator('[aria-pressed="true"]')
    .filter({ hasText: "在排" })
    .waitFor();
  const dates = guest.locator(".days button");
  await dates.nth(1).click();
  assert.equal(await query.inputValue(), "");
  await dates.first().click();
  assert.equal(await query.inputValue(), "第一项");
  await phases.getByRole("button", { name: /未完成.*1/ }).click();

  // Two changes during one outage must collapse to a single write on reconnect.
  await guest.context().setOffline(true);
  await visible(guest, /离线中.*队伍/);
  await click(guest, "未购买");
  await guest.locator(".p-pending[aria-pressed=true]").first().waitFor();
  await click(guest, "已购买");
  await phases.getByRole("button", { name: /未完成.*0/ }).waitFor();
  await click(guest, "清除筛选");
  assert.equal(await query.inputValue(), "");
  await guest.locator(".p-bought[aria-pressed=true]").first().waitFor();
  assert.equal((await snapshot()).booths[0].progress, "queued");
  await guest.context().setOffline(false);
  await visible(host, /修改人 乙/, 3500);
  assert.equal((await snapshot()).booths[0].progress, "bought");
  assert.equal(writes.filter((w) => w === "PATCH /api/booths/" + id).length, 2);

  await click(guest, "个人版");
  const companyTab = button(guest.locator(".top .days"), "企业摊");
  await companyTab.tap();
  await visible(guest, /Day 1.*本日尚未添加企业摊位/);
  assert.equal(await companyTab.getAttribute("aria-pressed"), "true");
  for (const day of [2, 1]) {
    await dates.nth(day - 1).tap();
    await guest
      .locator(".days button.active")
      .filter({ hasText: "Day " + day })
      .waitFor();
    await companyTab.tap();
    await click(guest.locator(".top"), "添加摊位");
    const dialog = guest.locator("dialog[open]");
    await dialog.locator('[name="name"]').fill("Demo Booth");
    await dialog.locator('[name="space"]').fill("1111");
    await dialog.locator('button[type="submit"].primary').tap();
    await visible(guest.locator(".company-grid"), "Demo Booth");
    await guest.locator('.company-grid a[href*=".pdf#page=10"]').waitFor();
  }
  await guest.getByPlaceholder("企业名称或摊位号").fill("Demo Booth");
  async function addItem(name) {
    await guest.getByPlaceholder("物品名称").first().fill(name);
    await guest.locator("dialog button[type=submit].primary").tap();
    await visible(guest.locator("dialog"), name);
  }
  await click(guest, "添加物品");
  const purchaseDay = guest.getByLabel("购买日期");
  const booth = guest.locator('select[name="boothId"]');
  const firstDay = await booth.inputValue();
  await purchaseDay.selectOption("2");
  assert.notEqual(await booth.inputValue(), firstDay);
  await purchaseDay.selectOption("1");
  assert.equal(await booth.inputValue(), firstDay);
  await addItem("第二项");
  await guest.locator("dialog .share-toggle").click();
  await button(guest, "移出队伍列表").waitFor();
  await visible(host, "第二项");
  await click(guest.locator("dialog"), "添加物品");
  await addItem("追加");
  await visible(host, "追加");
  await guest.keyboard.press("Escape");
  await click(guest, "品书库");
  const shared = await snapshot();
  assert.equal(shared.booths.length, 1);
  assert.equal(shared.items.length, 3);
  await click(guest, "队伍列表");
  await visible(guest, "第二项");
  await click(guest, "个人版");
  await click(guest, "品书库");
  await click(guest, "移出队伍列表");
  await button(guest, "加入队伍列表").waitFor();
  await host
    .getByText("第二项", { exact: true })
    .first()
    .waitFor({ state: "hidden" });
  assert.deepEqual(
    (await snapshot()).items.map((item) => item.name),
    ["第一项"],
  );
  assert.equal(writes.filter((w) => w === "POST /api/share").length, 3);

  await click(guest, "队伍列表");
  await guest.getByRole("button", { name: /Test/ }).first().click();
  await click(guest, "清除本机登录");
  await click(guest, "品书库");
  await visible(guest, "Demo Booth");
  assert.equal(await guest.locator(".share-toggle").count(), 0);
  assert.deepEqual(errors, []);
});

test("personal pick to team purchase on two phones, including failed share retry", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, token, snapshot, code, errors } = context;
  const buyer = await member(360, "en");
  const picker = await member(390);
  await buyer.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = key;
  }, token);
  await buyer.goto(base);
  await buyer.locator(".bar nav").getByRole("button", { name: "Team list", exact: true }).tap();
  await buyer.locator(".team-filters").waitFor();
  await picker.goto(
    base + "/?join=" + code + "&server=" + encodeURIComponent(base),
  );
  await picker.locator("[name=nickname]").fill("乙");
  await picker.locator("dialog button[type=submit]").tap();
  await picker.locator(".team-list").waitFor();
  await button(picker, "品书库").tap();
  await picker.locator(".top .primary").tap();
  const dialog = picker.locator("dialog[open]");
  const submit = () => dialog.locator('button[type="submit"].primary').tap();
  await dialog.locator('[name="name"]').fill("Demo Circle");
  await dialog.locator('[name="space"]').fill("ケ54a");
  await dialog.locator('[name="note"]').fill("仅供个人参考");
  await dialog.locator('[name="socialUrl"]').fill("https://x.com/example");
  await submit();
  const card = picker.locator(".gallery .entry").first();
  await card.locator(".quick-item").tap();
  const item = async (page, n, quantity) => {
    const row = page.locator(".batch-row").first();
    await row.locator('[name="name"]').fill(n);
    await row.locator('[name="price"]').fill("500");
    await row.locator('[name="quantity"]').fill(quantity);
  };
  await item(picker, "Book", "2");
  await dialog.locator(".share-order").tap();
  await dialog.waitFor({ state: "hidden" });
  const story = buyer.locator(".team-list .mr-story").first();
  await visible(story, "Book");
  const first = await snapshot();
  assert.equal(first.booths.length, 1);
  assert.ok(!JSON.stringify(first).includes("仅供个人参考"));
  assert.equal(first.items.length, 1);
  await story.locator(".mr-actions .primary").tap();
  await item(buyer, "Book", "1");
  await buyer.locator('dialog button[type="submit"]').tap();
  await buyer.locator("dialog[open]").waitFor({ state: "hidden" });
  await visible(story.locator(".booth-order b"), "3");
  await buyer.locator(".team-filters input").fill("book");
  await buyer.locator(".team-phases button").nth(1).tap();
  await story.locator(".mr-space").tap();
  const map = buyer.locator(".cv-circle").first();
  await visible(map, /Booth total.*1,500/);
  assert.equal(await map.locator(".booth-order > div").count(), 1);
  assert.equal(await map.locator(".booth-order b").innerText(), "3");
  assert.equal(
    await map
      .getByRole("link", { name: "X", exact: true })
      .getAttribute("href"),
    "https://x.com/example",
  );
  const stall = await buyer
    .locator('.atlas-slot[data-side="a"]')
    .first()
    .boundingBox();
  const panel = await buyer.locator(".cv-info").boundingBox();
  assert.ok(
    stall.y + stall.height <= panel.y,
    "the order must leave the booth visible",
  );
  await map.locator("button.p-queued").tap();
  await map.locator("button.p-queued[aria-pressed=true]").waitFor();
  await visible(card.locator(".shared-progress .p-queued"), /甲/);
  await picker.locator(".bar nav").getByRole("button", { name: "队伍列表", exact: true }).tap();
  await visible(picker, /修改人 甲/);
  await map.locator("button.p-bought").tap();
  await picker.locator(".mr-team button.p-bought[aria-pressed=true]").waitFor();
  await buyer.locator(".bar nav").getByRole("button", { name: "Team list", exact: true }).tap();
  await buyer.locator(".team-clear").waitFor();
  assert.equal(await buyer.locator(".team-filters input").inputValue(), "book");
  await buyer.locator(".team-clear").tap();
  await buyer.locator(".bar nav").getByRole("button", { name: "Shopping", exact: true }).tap();
  await buyer.locator(".order-locate").tap();
  await map.locator("button.p-bought[aria-pressed=true]").waitFor();
  assert.equal((await snapshot()).booths[0].progress, "bought");
  await button(picker, "品书库").tap();
  await card.locator(".share-toggle[aria-pressed=true]").tap();
  await card.locator(".share-toggle[aria-pressed=false]").waitFor();
  assert.deepEqual(
    (await snapshot()).items.map((i) => i.quantity),
    [1],
  );

  await card.locator(".quick-item").tap();
  await item(picker, "Private", "1");
  await button(dialog, "保存到个人清单").tap();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(
    (await snapshot()).items.map((i) => i.quantity),
    [1],
  );

  // A rejected share must leave one new local item, with no second batch on retry.
  await picker.route(
    "**/api/share",
    (r) => r.fulfill({ status: 400, json: { error: "retry" } }),
    { times: 1 },
  );
  await card.locator(".quick-item").tap();
  await item(picker, "Badge", "1");
  await dialog.locator(".share-order").tap();
  await visible(dialog, /已保存在个人清单/);
  await dialog.locator(".share-toggle").tap();
  await dialog.locator(".share-toggle[aria-pressed=true]").waitFor();
  assert.deepEqual((await snapshot()).items.map((i) => i.name).sort(), [
    "Badge",
    "Book",
    "Book",
    "Private",
  ]);
  assert.deepEqual(errors, []);
});

test("first booth opens item entry, filters keep partial purchases visible and preserve daily totals", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, errors } = context;
  const page = await member(390);
  await page.goto(base);
  await button(page, "购买清单").tap();
  await page.locator(".shopping .empty button").tap();
  const dialog = page.locator("dialog[open]");
  await dialog.locator('[name="name"]').fill("星屑工房");
  await dialog.locator('[name="space"]').fill("ケ54a");
  await dialog.locator(".continue-order").tap();
  await dialog.locator(".batch-name input").first().fill("新刊");
  assert.match(
    await dialog.locator("select[name=boothId] option:checked").innerText(),
    /星屑工房/,
  );
  await dialog.locator('[name="quantity"]').first().fill("2");
  await dialog.locator('[name="price"]').first().fill("500");
  await dialog.locator("button.primary[type=submit]").tap();
  const group = page.locator(".purchase-group");
  await visible(group, "新刊");
  await page.locator(".totals summary").tap();
  await page.locator(".totals input").fill("８００");
  await visible(page.locator(".totals"), /全部买齐将超出预算.*200/);
  await page.locator(".totals summary").tap();
  const filters = page.locator(".order-filters");
  await filters.locator("input").fill("新刊");
  await group.locator(".item button[title=编辑物品]").tap();
  await dialog.locator("[name=purchased]").fill("1");
  await dialog.locator("button.primary[type=submit]").tap();
  await group.locator("button.p-bought").tap();
  await filters.locator("button[aria-pressed]").tap();
  await visible(group, "新刊");
  await visible(page.locator(".shopping .sectiontitle"), /已花.*500/);
  await filters.locator("input").fill("不存在");
  await group.waitFor({ state: "hidden" });
  await visible(page.locator(".sumline"), /预计.*1,000/);
  await filters.locator("button.flat").tap();
  await group.waitFor();
  await group.locator(".item button[title=编辑物品]").tap();
  await dialog.locator("[name=purchased]").fill("");
  await dialog.locator("button.primary[type=submit]").tap();
  await filters.locator("button[aria-pressed]").tap();
  await group.waitFor({ state: "hidden" });
  await visible(page.locator(".shopping .sectiontitle"), /已花.*1,000/);
  assert.deepEqual(errors, []);
});

test("one booth keeps several items, bundles, members and per-item purchases separate", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, token, member, code, errors, snapshot, api } = context;
  const page = await member(390);
  await page.goto(
    base + "/?join=" + code + "&server=" + encodeURIComponent(base),
  );
  await page.locator("[name=nickname]").fill("乙");
  await page.locator("dialog button[type=submit]").tap();
  await page.locator(".team-list").waitFor();
  await button(page, "品书库").tap();
  await page.locator(".top .primary").tap();
  const dialog = page.locator("dialog[open]");
  await dialog.locator("[name=name]").fill("星屑工房");
  await dialog.locator("[name=space]").fill("ケ54a");
  await dialog.locator("[name=socialUrl]").fill("https://x.com/example");
  await dialog.locator(".continue-order").tap();
  const rows = dialog.locator(".batch-row");
  for (const [i, name, qty, price, bundle] of [
    [0, "新刊", "2", "500"],
    [1, "徽章", "1", "300"],
    [2, "套装", "1", "1200", "蓝色"],
    [3, "套装", "1", "1200", "红色"],
  ]) {
    if (i) await dialog.locator(".batch-total button").tap();
    const row = rows.nth(i);
    await row.locator("[name=name]").fill(name);
    await row.locator("[name=quantity]").fill(qty);
    await row.locator("[name=price]").fill(price);
    if (bundle || !i) {
      await row.locator("summary").tap();
      if (bundle) await row.locator("[name=bundle]").fill(bundle);
      else await row.locator("[name=limit]").fill("2");
    }
  }
  await visible(dialog.locator(".batch-total"), /3,700/);
  await dialog.locator(".share-order").tap();
  await dialog.waitFor({ state: "hidden" });
  const initial = await snapshot();
  assert.equal(initial.booths.length, 1);
  assert.equal(initial.items.length, 4);
  const boothId = initial.booths[0].id;
  await api("items/batch", token, {
    boothId,
    rows: [
      { name: "新刊", quantity: 1, price: 500 },
      { name: "徽章", quantity: 1, price: 400 },
    ],
  });
  await button(page, "队伍列表").tap();
  const story = page.locator(".team-list .mr-story").first();
  await visible(story.locator(".booth-order"), /4,600/);
  assert.equal(await story.locator(".booth-order > div").count(), 5);
  await visible(story.locator(".booth-order"), /超过限购数量/);
  await button(page, "购买清单").tap();
  const group = page.locator(".purchase-group");
  const lines = group.locator(".item");
  await lines.nth(5).waitFor();
  const red = lines.filter({ hasText: "红色" });
  await red.locator(".line-check").tap();
  await visible(group, /待购 6 件.*3,400/);
  assert.deepEqual(
    (await snapshot()).items.filter((i) => i.purchased).map((i) => i.bundle),
    ["红色"],
  );
  const filters = page.locator(".order-filters");
  await filters.locator("button[aria-pressed]").tap();
  await red.waitFor({ state: "hidden" });
  assert.equal(await lines.count(), 5);
  await filters.locator("input").fill("红色");
  await group.waitFor({ state: "hidden" });
  await filters.locator("input").fill("徽章");
  await lines.nth(1).waitFor();
  assert.equal(await lines.count(), 2);
  await filters.locator("button.flat").tap();
  await red.locator(".line-check").tap();
  await visible(group, /待购 7 件.*4,600/);
  await page.locator(".shopping .sectiontitle input").check();
  await page.locator(".totals summary").tap();
  assert.equal(await page.locator(".totals button.balance").count(), 4);
  assert.equal(await lines.count(), 4);
  await page.locator(".totals summary").tap();
  await group.locator(".append-order").tap();
  assert.equal(
    await dialog.locator("select[name=boothId]").inputValue(),
    boothId,
  );
  await dialog.locator(".dialogtitle button").tap();
  assert.deepEqual(errors, []);
});

test("a saved remote HTTP server offers the team address editor without sending credentials", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, errors } = context;
  const page = await member(390);
  const outgoing = [];
  page.on("request", (req) => {
    if (req.url().startsWith("http://team.invalid/")) outgoing.push(req.url());
  });
  await page.addInitScript(() => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = "dummy";
    localStorage["cmcomp.server"] = "http://team.invalid";
  });
  await page.goto(base);
  await click(page, "更改队伍服务器");
  const server = page.locator('dialog input[name="server"]');
  await server.waitFor();
  assert.equal(await server.inputValue(), "http://team.invalid");
  assert.deepEqual(outgoing, []);
  assert.deepEqual(errors, []);
});

test("offline edits to a deleted booth can be reviewed and dismissed after reconnect", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { api, base, member, token, errors } = context;
  const { id } = await api("booths", token, {
    day: 1, hall: "东1", space: "A01", name: "Fixture",
  });
  await api("items", token, { name: "Book", boothId: id });
  const page = await member(390);
  await page.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = key;
  }, token);
  await page.goto(base);
  await click(page, "队伍列表");
  await visible(page, "Book");
  await page.context().setOffline(true);
  await visible(page, /离线中.*队伍/);
  await click(page, "在排");
  await page.locator(".p-queued[aria-pressed=true]").first().waitFor();
  const deleted = await fetch(base + "/api/booths/" + id, {
    method: "DELETE", headers: { Authorization: "Bearer " + token },
  });
  assert.equal(deleted.status, 200);
  await page.context().setOffline(false);
  const message = page.getByText(/未同步的更改已保留在本机/).first();
  await message.waitFor();
  await page.reload();
  await message.click();
  await page.locator("details.sync-note pre").filter({ hasText: "queued" }).waitFor();
  await click(page, "删除这条本机记录");
  await message.waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
});

test("corporate tab reads the signed-in viewport, preserves personal stars and clears session images on login loss", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, errors } = context;
  const page = await member(390);
  const requests = [];
  let login = false;
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action !== "companies")
      return route.fulfill({ json: { status: "idle", rows: [] } });
    requests.push(body.next);
    const boothId = body.next ? "12" : "11";
    const row = {
      boothId,
      space: "",
      hall: "",
      name: "Example " + boothId,
      circleUrl: "https://webcatalog.circle.ms/booth/" + boothId,
      thumbnailUrl:
        "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
    };
    return route.fulfill({
      json: login
        ? { status: "login", rows: [] }
        : { status: "ready", rows: [row], more: !body.next },
    });
  });
  await page.goto(base);
  await click(page.locator(".top .days"), "企业摊");
  const grid = page.locator(".company-grid");
  await visible(grid, "Example 11");
  await grid.locator("img").first().waitFor();
  assert.equal(await grid.locator('a[href$="/booth/11"]').count(), 1);
  await page.mouse.wheel(0, 500);
  await visible(grid, "Example 12");
  assert.deepEqual(requests, [false, true]);
  await click(grid, "星标 Example 11");
  await button(grid, "取消星标 Example 11").waitFor();
  await visible(grid, "Example 12");
  login = true;
  await click(page.locator(".company-session"), "刷新");
  await visible(page, "登录 Circle.ms 后自动读取企业摊");
  assert.equal(await grid.locator("img").count(), 0);
  await visible(grid, "Example 11");
  assert.equal(await grid.getByText("Example 12").count(), 0);
  const pin = 'a[href="https://webcatalog.circle.ms/map?boothId=11&hall=c1"]';
  await grid.locator(pin).waitFor();
  await grid.locator(".company-name").click();
  await page.locator("dialog[open]").locator(pin).waitFor();
  assert.deepEqual(errors, []);
});

test("team import reports stored count", async (t) => {
  const { member, base, token, snapshot } = await setup(t);
  const host = await member(1280);
  await host.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = key;
  }, token);
  await host.goto(base);
  await host.locator('button[title="批量导入"]').click();
  await host
    .locator('textarea[name="raw"]')
    .fill("Alpha,1,东1,カ-23a\nBeta,1,东1,カ-23a");
  await host.locator("dialog button[type=submit]").click();
  const toast = host.getByText(/已导入.*个摊位/).first();
  await toast.waitFor();
  const booths = (await snapshot()).booths;
  assert.equal(booths.length, 1);
  assert.match(
    await toast.innerText(),
    new RegExp("已导入 *" + booths.length + " *个摊位"),
  );
});

test("慢网下首次队伍读取超过轮询间隔也能显示", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, token, errors } = context;
  const page = await member(390);
  await page.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = key;
  }, token);
  let reads = 0;
  await page.route("**/api/team", async (route) => {
    reads++;
    await new Promise((resolve) => setTimeout(resolve, 10000));
    await route.continue();
  });
  await page.goto(base);
  await page.locator(".team-name").filter({ hasText: "Test" }).waitFor({
    timeout: 15000,
  });
  assert.equal(reads, 1);
  assert.deepEqual(errors, []);
});
