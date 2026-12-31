import { searchMapByTouch } from "./search-input.mjs";
import { mockCatalogExtension } from "./catalog-extension-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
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
  let app = createApp(dir, { CMCOMP_MODE: "combined" });
  async function stop() {
    if (!app.listening) return;
    const closed = once(app, "close");
    app.close();
    app.closeAllConnections();
    await closed;
  }
  async function restartWithSnapshot(restore) {
    const port = app.address().port;
    await stop();
    const db = join(dir, "cmcomp.sqlite");
    const backup = join(dir, "backup.sqlite");
    if (restore) await copyFile(backup, db);
    else await copyFile(db, backup);
    app = createApp(dir, { CMCOMP_MODE: "combined" });
    app.listen(port, "127.0.0.1");
    await once(app, "listening");
  }
  t.after(async () => {
    await browser.close();
    await stop();
    await rm(dir, { recursive: true, force: true });
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const base = "http://127.0.0.1:" + app.address().port;
  const errors = [];
  async function member(width, locale = "zh-CN") {
    const context = await browser.newContext({
      viewport: { width, height: 850 },
      serviceWorkers: "block",
      locale,
      hasTouch: true,
      isMobile: width < 600,
    });
    const page = await context.newPage();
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
  return { app, api, base, member, token, snapshot, code, errors, restartWithSnapshot };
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
  const toggle = guest.locator(".team-filters .filter-toggle");
  await toggle.tap();
  assert.equal(await toggle.locator("span").innerText(), "1");
  assert.equal(await guest.locator(".team-filters select").first().isVisible(), false);
  assert.equal(await query.inputValue(), "第一项");
  assert.ok(await clear.isVisible());
  await toggle.tap();
  assert.equal(await guest.locator(".team-filters select").nth(2).inputValue(), "queued");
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
  await visible(guest, "尚未添加企业摊位");
  assert.equal(await companyTab.getAttribute("aria-pressed"), "true");
  for (const day of [2, 1]) {
    await dates.nth(day - 1).tap();
    await guest
      .locator(".days button.active")
      .filter({ hasText: "Day " + day })
      .waitFor();
    await companyTab.tap();
    if (day === 1)
      await visible(guest.locator(".company-grid"), "Demo Booth");
    await click(guest.locator(".top"), "添加摊位");
    const dialog = guest.locator("dialog[open]");
    await dialog.locator('[name="name"]').fill("Demo Booth");
    await dialog.locator('[name="space"]').fill("1111");
    await dialog.locator('button[type="submit"].primary').tap();
    await visible(guest.locator(".company-grid"), "Demo Booth");
    await guest.locator('.company-grid a[href*=".pdf#page=10"]').waitFor();
  }
  assert.equal(await guest.locator(".company-grid article").count(), 1);
  assert.equal(await guest.locator(".company-filter small").innerText(), "1 个摊位");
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

test("品书库多选同步与移出只修改本人勾选的分享，保留队友及独立订单", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { api, base, member, token, snapshot, errors } = context;
  const booths = ["Alpha", "Beta", "Gamma", "Delta"].map((name, i) => ({
    id: "b" + i,
    name,
    day: 1,
    hall: "东1",
    space: `A0${i + 1}a`,
  }));
  await api("personal", token, {
    revision: 0,
    booths,
    items: booths.map(({ id, name }, i) => ({
      id: "i" + i,
      boothId: id,
      name: name + " Book",
      quantity: i + 1,
      price: 500,
    })),
  });
  const phone = await member(360);
  await phone.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "personal";
    localStorage["cmcomp.token"] = key;
  }, token);
  await phone.goto(base);
  await click(phone, "我的队伍");
  await phone.getByLabel("同步个人购买需求", { exact: true }).check();
  await visible(phone, "个人购买需求已同步");
  await phone.keyboard.press("Escape");
  await click(phone, "品书库");
  const gallery = phone.locator(".gallery");
  const first = gallery.locator(".entry").filter({ hasText: "Alpha" });
  await click(first, "加入队伍列表");
  await button(first, "移出队伍列表").waitFor();
  const existing = await snapshot();
  const writes = [];
  phone.on("request", (request) => {
    if (request.url() === base + "/api/share" && request.method() === "POST")
      writes.push(request.postDataJSON().source);
  });
  await click(gallery, "多选");
  const add = (n) => button(gallery, "加入队伍 (" + n + ")");
  const withdraw = (n) => button(gallery, "移出队伍 (" + n + ")");
  assert.ok(await add(0).isDisabled());
  assert.ok(await withdraw(0).isDisabled());
  const pick = (name) =>
    gallery.getByRole("checkbox", {
      name: "选择 " + name,
      exact: true,
    });
  await pick("Beta").check();
  const search = gallery.locator(".tools input");
  await search.fill("Delta");
  await pick("Gamma").waitFor({ state: "hidden" });
  await click(gallery, "全选匹配项");
  assert.ok(await pick("Delta").isChecked());
  assert.match(await gallery.locator(".gallery-selection strong").innerText(), /已选 2.*隐藏 1/);
  await search.fill("");
  await pick("Gamma").waitFor();
  await pick("Delta").uncheck();
  await click(gallery, "连续浏览");
  await gallery.locator(".menu-reader").waitFor();
  assert.ok(await pick("Beta").isChecked());
  assert.equal(await pick("Delta").isChecked(), false);
  await pick("Gamma").check();
  await click(gallery, "网格");
  await first.waitFor();
  assert.ok(await pick("Beta").isChecked());
  assert.ok(await pick("Gamma").isChecked());
  assert.deepEqual(writes, []);
  await pick("Alpha").check();
  assert.ok(await withdraw(1).isEnabled());
  await add(2).tap();
  await add(0).waitFor();
  assert.ok(await pick("Alpha").isChecked());
  assert.equal(await pick("Beta").isChecked(), false);
  assert.ok(await withdraw(1).isEnabled());
  await click(gallery, "取消");
  assert.deepEqual(writes.sort(), ["b1", "b2"]);
  const shared = await snapshot();
  assert.deepEqual(
    shared.shares.find((s) => s.source === "b0"),
    existing.shares[0],
  );
  assert.deepEqual(shared.booths.map((b) => b.name).sort(), [
    "Alpha",
    "Beta",
    "Gamma",
  ]);
  for (const booth of shared.booths) {
    const items = shared.items.filter((i) => i.boothId === booth.id);
    assert.deepEqual(
      items.map((i) => i.name),
      [booth.name + " Book"],
    );
  }
  await click(phone, "队伍列表");
  await visible(phone, "Beta Book");
  await visible(phone, "Gamma Book");

  // Identical local booth and item IDs across members must remain independent.
  const peer = await api("join", "", { code: context.code, nickname: "乙" });
  for (const i of [1, 3]) {
    await api("share", peer.token, {
      event: "C109",
      source: booths[i].id,
      booth: booths[i],
      items: [{ id: "i" + i, name: "Peer " + i, quantity: 2, price: 300 }],
    });
  }
  await api("items", token, {
    boothId: shared.booths.find((b) => b.name === "Gamma").id,
    name: "Independent order",
    quantity: 1,
    price: 350,
  });
  const before = await snapshot();
  const privateBefore = await api("personal", token);
  writes.length = 0;
  await click(phone, "品书库");
  await click(gallery, "多选");
  await pick("Delta").check();
  assert.ok(await withdraw(0).isDisabled());
  assert.ok(await add(1).isEnabled());
  await click(gallery, "全选匹配项");
  await pick("Alpha").uncheck();
  await click(gallery, "连续浏览");
  assert.ok(await pick("Beta").isChecked());
  assert.ok(await pick("Gamma").isChecked());
  assert.ok(await pick("Delta").isChecked());
  assert.ok(await add(1).isEnabled());
  assert.deepEqual(writes, []);
  await withdraw(2).tap();
  await withdraw(0).waitFor();
  assert.ok(await pick("Delta").isChecked());
  assert.equal(await pick("Gamma").isChecked(), false);
  assert.ok(await add(1).isEnabled());
  assert.deepEqual(writes.sort(), ["b1", "b2"]);
  const after = await snapshot();
  const keep = (member, source) =>
    member !== before.me.id || !["b1", "b2"].includes(source);
  assert.deepEqual(after.items, before.items.filter((i) => keep(i.requesterId, i.source)));
  assert.deepEqual(after.shares, before.shares.filter((s) => keep(s.memberId, s.source)));
  assert.deepEqual(after.booths.map((b) => b.id), before.booths.map((b) => b.id));
  assert.deepEqual(await api("personal", token), privateBefore);
  await click(phone, "队伍列表");
  await visible(phone, "Peer 1");
  await visible(phone, "Independent order");
  assert.equal(await phone.getByText("Beta Book", { exact: true }).count(), 0);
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
  await visible(page.locator(".shopping .sectiontitle"), /已购买 0 \/ 1 摊.*已花.*500/);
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
  await visible(page.locator(".shopping .sectiontitle"), /已购买 1 \/ 1 摊.*已花.*1,000/);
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
  const summary = page.locator(".shopping .sectiontitle");
  for (let index = 0; index < 4; index++) {
    const check = lines.nth(index).locator(".line-check");
    await check.tap();
    await lines.nth(index).locator('.line-check[aria-pressed="true"]').waitFor();
  }
  await visible(summary, /已购买 1 \/ 1 摊/);
  await summary.locator("input").uncheck();
  await visible(summary, /已购买 0 \/ 1 摊/);
  for (let index = 4; index < 6; index++) {
    await lines.nth(index).locator(".line-check").tap();
    await lines.nth(index).locator('.line-check[aria-pressed="true"]').waitFor();
  }
  await visible(summary, /已购买 1 \/ 1 摊/);
  assert.equal((await snapshot()).booths[0].progress, "pending");
  await button(page, "队伍列表").tap();
  const phases = page.locator(".team-phases");
  await phases.getByRole("button", { name: /未完成.*0/ }).waitFor();
  await page.locator(".team-filters select").nth(2).selectOption("bought");
  await story.locator(".progress-badge.p-bought").waitFor();
  await button(page, "购买清单").tap();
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

test("corporate detail and card use the same purchase day for a manual star and an official booth", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, errors } = context;
  const page = await member(390);
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", (route) =>
    route.fulfill({
      json: route.request().postDataJSON().action === "companies"
        ? {
            status: "ready", snapshot: true, more: false,
            rows: [{ boothId: "81", name: "Official", hall: "西3·4", space: "1111" }],
          }
        : { status: "idle", rows: [] },
    }),
  );
  await page.goto(base);
  const days = page.locator(".top .days");
  const grid = page.locator(".company-grid");
  const dialog = page.locator("dialog[open]");
  await click(days, "企业摊");
  await visible(grid, "Official");
  await click(page.locator(".top"), "添加摊位");
  await dialog.locator('[name="name"]').fill("Manual");
  await dialog.locator('[name="space"]').fill("1111");
  await dialog.locator('button[type="submit"].primary').click();
  await visible(grid, "Manual");
  if (await button(grid, "星标 Manual").count()) await click(grid, "星标 Manual");
  await button(grid, "取消星标 Manual").waitFor();
  const manual = await grid.locator("article").getAttribute("data-settings-id");
  await days.getByRole("button", { name: /Day 2/ }).click();
  await click(days, "企业摊");
  await button(grid, "取消星标 Manual").waitFor();
  assert.equal(await grid.locator("article").count(), 1);
  const target = dialog.locator('select[name="boothId"]');
  const date = dialog.getByLabel("购买日期");
  await click(grid, "添加物品");
  assert.equal(await target.inputValue(), "corp-2-ms-81");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await grid.locator(".company-name").click();
  await dialog.locator("[data-add-item]").click();
  assert.equal(await target.inputValue(), "corp-2-ms-81");
  assert.equal(await date.inputValue(), "2");
  await date.selectOption("1");
  assert.equal(await target.inputValue(), manual);
  await date.selectOption("3");
  assert.equal(await target.inputValue(), "corp-3-ms-81");
  await date.selectOption("2");
  assert.equal(await target.inputValue(), "corp-2-ms-81");
  await dialog.getByPlaceholder("物品名称").first().fill("Day two order");
  await dialog.locator("button.primary").last().click();
  await visible(dialog, "Day two order");
  const saved = await page.evaluate(async () => {
    const read = (req) => new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await read(indexedDB.open("cmcomp-personal"));
    const data = await read(db.transaction("workspace").objectStore("workspace").get("C109"));
    db.close();
    return data.items.find((item) => item.name === "Day two order")?.boothId;
  });
  assert.equal(saved, "corp-2-ms-81");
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
  const days = page.locator(".top .days");
  await days.getByRole("button", { name: /Day 2/ }).click();
  await click(days, "企业摊");
  await click(page.locator(".company-filter"), "星标");
  const toggle = page.locator(".company-filter .filter-toggle");
  await toggle.click();
  assert.equal(await toggle.locator("span").innerText(), "1");
  assert.equal(await page.locator(".company-filter input").isVisible(), true);
  await button(grid, "取消星标 Example 11").waitFor();
  await toggle.click();
  assert.equal(await grid.locator("article").count(), 1);
  await click(grid, "添加物品");
  assert.equal(await page.getByLabel("购买日期").inputValue(), "2");
  await page.keyboard.press("Escape");
  await click(page.locator(".company-filter"), "星标");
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
  assert.doesNotMatch(await page.locator("dialog[open] .detail").innerText(), /Day [123]/);
  await page.addInitScript(() => Object.defineProperty(navigator, "onLine", {value:false}));
  await page.goto(base);
  await click(page.locator(".top .days"), "企业摊");
  await visible(page.locator(".company-session"), "离线");
  await visible(grid, "Example 11");
  assert.equal(await grid.locator("article").count(), 1);
  assert.equal(await grid.locator("img").count(), 0);
  assert.deepEqual(requests, [false, true, false]);
  assert.deepEqual(errors, []);
});

test("corporate directory survives tab changes, delayed images and a timed-out refresh", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, errors } = context;
  const page = await member(390);
  const requests = [];
  const rows = Array.from({ length: 127 }, (_, i) => ({
    boothId: String(i + 1),
    name: "Booth " + (i + 1),
  }));
  const { promise, resolve } = Promise.withResolvers();
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action !== "companies")
      return route.fulfill({ json: { status: "idle", rows: [] } });
    requests.push(body.next);
    if (requests.length === 1)
      return route.fulfill({ json: { status: "loading", progress: 71, more: true } });
    if (requests.length === 2)
      return route.fulfill({ json: { status: "ready", rows, snapshot: true, more: true } });
    if (requests.length === 4)
      return route.fulfill({ json: { status: "timeout", rows: [], more: false } });
    if (requests.length === 5)
      return route.fulfill({ json: {
        status: "ready", snapshot: true, more: false, total: 15, rows: rows.slice(0, 15),
      } });
    await promise;
    return route.fulfill({
      json: {
        status: "ready", snapshot: !body.next, more: false,
        rows: rows.map((row) => ({
          ...row,
          thumbnailUrl: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
        })),
      },
    });
  });
  await page.goto(base);
  const days = page.locator(".top .days");
  const session = page.locator(".company-session");
  const grid = page.locator(".company-grid");
  await click(days, "企业摊");
  await visible(grid, "Booth 127");
  assert.equal(await grid.locator("article").count(), 127);
  assert.equal(await page.locator(".company-filter small").innerText(), "127 个摊位");
  await page.locator(".company-filter input").fill("Booth 127");
  assert.equal(await page.locator(".company-filter small").innerText(), "1 个摊位");
  assert.equal(await grid.locator("article").count(), 1);
  await days.getByRole("button", { name: /Day 2/ }).click();
  await click(days, "企业摊");
  await visible(grid, "Booth 127");
  assert.equal(await page.locator(".company-filter small").innerText(), "127 个摊位");
  resolve();
  await session.getByText(/127\/127/).waitFor();
  assert.equal(await grid.locator("article").count(), 127);
  await click(days, "企业摊");
  await click(days, "企业摊");
  await session.getByText(/127\/127/).waitFor();
  assert.deepEqual(requests, [false, true, true]);
  await click(session, "刷新");
  await visible(session, "企业列表加载超时，请重试");
  assert.equal(await grid.locator("article").count(), 127);
  await click(session, "重试");
  await visible(session, "官网企业摊 15/127");
  assert.equal(await grid.locator("article").count(), 127);
  await visible(grid, "Booth 127");
  await click(session, "重试");
  await button(session, "刷新").waitFor();
  assert.deepEqual(requests, [false, true, true, false, false, false]);
  assert.deepEqual(errors, []);
});

test("corporate offline first visit waits for local storage and explains how to load the directory", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, errors } = context;
  const page = await member(390);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "onLine", { value: false });
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, ...args) => {
      const request = open(name, ...args);
      if (name.includes("cmcomp-companies:")) {
        request.addEventListener("success", (event) => {
          event.stopImmediatePropagation();
          window.finishRestore = () => request.onsuccess(event);
        });
      }
      return request;
    };
  });
  await page.goto(base);
  await click(page.locator(".top .days"), "企业摊");
  const directory = page.locator(".company-directory");
  await visible(directory, "正在读取本机企业摊目录…");
  assert.doesNotMatch(await directory.innerText(), /尚未添加|本机还没有/);
  await page.waitForFunction(() => !!window.finishRestore);
  await page.evaluate(() => window.finishRestore());
  await visible(directory, "本机还没有本届企业摊目录。联网后连接 Circle.ms 即可读取。");
  assert.doesNotMatch(await directory.innerText(), /尚未添加|正在读取|正在显示/);
  assert.deepEqual(errors, []);
});

test("corporate offline directory shows saved names even without images", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, errors } = context;
  const page = await member(390);
  await mockCatalogExtension(page);
  let calls = 0;
  await page.route("**/api/agent/webcatalog", (route) => {
    if (route.request().postDataJSON().action !== "companies")
      return route.fulfill({ json: { status: "idle", rows: [] } });
    calls++;
    return route.fulfill({ json: {
      status: "ready", snapshot: true, rows: [{ boothId: "11", name: "Local Booth" }],
    } });
  });
  await page.goto(base);
  await click(page.locator(".top .days"), "企业摊");
  const session = page.locator(".company-session");
  await session.locator("summary").filter({ hasText: "0/1" }).waitFor();
  await button(session, "重试").waitFor();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "onLine", { value: false });
  });
  await page.goto(base);
  await click(page.locator(".top .days"), "企业摊");
  await visible(session, "正在显示本机保存的企业摊资料，部分图片可能不可用。");
  await visible(page.locator(".company-grid"), "Local Booth");
  await session.locator("summary").filter({ hasText: "0/1" }).waitFor();
  assert.doesNotMatch(await session.innerText(), /本机还没有|重试/);
  assert.equal(calls, 1);
  assert.deepEqual(errors, []);
});

test("corporate cache restores after reload offline, retains old images on partial refresh and clears independently", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, errors } = context;
  const page = await member(390);
  await mockCatalogExtension(page);
  await page.addInitScript(() => {
    if (localStorage.simulateOffline)
      Object.defineProperty(navigator, "onLine", { value: false });
  });
  const image = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
  let calls = 0;
  await page.route("**/api/agent/webcatalog", async (route) => {
    const input = route.request().postDataJSON();
    if (input.action !== "companies")
      return route.fulfill({ json: { status: "idle", rows: [] } });
    calls++;
    if (calls === 3)
      return route.fulfill({ json: { status: "timeout" } });
    const rows = calls === 1
      ? [{ boothId: "11", name: "First", thumbnailUrl: image },
         { boothId: "12", name: "Second", thumbnailUrl: image }]
      : [{ boothId: "11", name: "First updated" }];
    return route.fulfill({ json: { status: "ready", snapshot: true, more: calls === 2, rows } });
  });
  const session = page.locator(".company-session");
  const grid = page.locator(".company-grid");
  async function open() {
    await page.goto(base);
    await click(page.locator(".top .days"), "企业摊");
  }
  await open();
  await session.locator("summary").filter({ hasText: /2\/2/ }).waitFor();
  await click(grid, "星标 First");
  await button(grid, "取消星标 First").waitFor();
  await click(session, "刷新");
  await visible(session, "企业列表加载超时，请重试");
  await page.evaluate(() => { localStorage.simulateOffline = "1"; });
  await open();
  await visible(session, "离线");
  await visible(grid, "Second");
  await button(grid, "取消星标 First").waitFor();
  assert.equal(await grid.locator("img").count(), 2);
  await grid.locator("img").evaluateAll((imgs) => Promise.all(imgs.map(img => img.decode())));
  assert.equal(calls, 3);
  await page.locator(".company-filter input").fill("Second");
  assert.equal(await grid.locator("article").count(), 1);
  await page.locator(".company-filter input").fill("");
  await session.locator("summary").click();
  await click(session, "清空企业摊缓存");
  await session.locator("summary").waitFor({ state: "detached" });
  await open();
  await button(grid, "取消星标 First").waitFor();
  assert.equal(await grid.locator("article").count(), 1);
  await visible(session, "本机还没有本届企业摊目录。联网后连接 Circle.ms 即可读取。");
  assert.equal(await grid.locator("img").count(), 0);
  assert.equal(calls, 3);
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

test("队伍列表点击品书和第二张社团图都先打开对应摊位详情", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { api, base, member, token, errors } = context;
  const page = await member(390);
  await page.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = key;
  }, token);
  const images = "https://example.org/";
  await page.route(images + "*.svg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300"/></svg>',
    }),
  );
  for (const booth of [
    { name: "Menu A", space: "ケ54a", imageUrl: images + "menu.svg" },
    {
      name: "Cuts B",
      space: "ケ55ab",
      thumbnailUrl: images + "a.svg",
      secondThumbnailUrl: images + "b.svg",
    },
  ]) {
    await api("booths", token, { day: 1, hall: "东1", ...booth });
  }
  await page.goto(base);
  await click(page, "队伍列表");
  const sheet = page.locator("dialog.booth-sheet[open]");
  for (const [selector, name] of [
    [".mr-poster img", "Menu A"],
    [".mr-cuts img:last-child", "Cuts B"],
  ]) {
    const image = page.locator(".team-list " + selector);
    await image.scrollIntoViewIfNeeded();
    await page.waitForFunction(
      (target) => document.querySelector(target)?.naturalWidth > 0,
      ".team-list " + selector,
    );
    await image.tap();
    await sheet.waitFor();
    assert.equal(await page.locator(".mr-zoom[open]").count(), 0);
    assert.ok((await sheet.locator(".detail").innerText()).includes(name));
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden" });
  }
  assert.deepEqual(errors, []);
});

test("自建服务个人恢复链接可直接打开或粘贴，旧码仍可用且不新建成员", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { app, base, member, token, snapshot, errors } = context;
  const requests = [];
  app.on("request", (req) => requests.push(req.url));
  const host = await member(1280);
  await host.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = key;
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (link) => { window.copied = link; } },
    });
  }, token);
  await host.goto(base);
  await host.locator("header .team-name").click();
  await click(host, "复制个人恢复链接");
  const link = await host.evaluate(() => window.copied);
  assert.equal(new URLSearchParams(new URL(link).hash.slice(1)).get("server"), base);
  for (const method of ["open", "paste", "legacy"]) {
    const device = await member(390);
    const server = method === "paste" ? base + "/reverse-proxy" : base;
    if (method === "open") {
      await device.goto(link);
    } else {
      await device.goto(base);
      await click(device, "我的队伍");
      if (method === "paste") {
        await click(device, "加入队伍");
        await device.route("**/reverse-proxy/api/**", (route) =>
          route.continue({ url: route.request().url().replace("/reverse-proxy", "") }),
        );
        const pasted = new URL(link);
        pasted.hash = new URLSearchParams({ recover: token, server });
        await device.locator('dialog input[name="code"]').fill(pasted.href);
      } else {
        await click(device, "恢复个人身份");
        await device.locator('dialog input[name="resume"]').fill(token);
        await device.locator('dialog input[name="server"]').fill(base);
      }
    }
    const checkbox = device.locator('dialog input[name="syncPersonal"]');
    await checkbox.waitFor();
    assert.equal(await checkbox.isChecked(), false);
    assert.equal(new URL(device.url()).hash, "");
    assert.equal(await device.evaluate(() => localStorage["cmcomp.token"]), undefined);
    await device.locator("dialog button[type=submit]").click();
    await device.locator("header .team-name").filter({ hasText: "Test" }).waitFor();
    assert.deepEqual(
      await device.evaluate(() => [localStorage["cmcomp.token"], localStorage["cmcomp.server"]]),
      [token, server],
    );
    await click(device, "个人版");
    await button(device, "我的队伍").waitFor();
    await device.close();
  }
  assert.equal((await snapshot()).members.length, 1);
  assert.ok(requests.every((url) => !url.includes(token) && !url.startsWith("/api/join")));
  assert.deepEqual(errors, []);
});

test("personal recovery merges private purchases on two devices without publishing", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, token, api, snapshot, errors } = context;
  const { recoveryLink } = await import("../src/teamEndpoint.js");
  const link = recoveryLink(base, "C109", base, token);
  const phone = await member(390),
    desktop = await member(1280);
  async function restore(page) {
    await page.goto(link);
    await page.locator('input[name="syncPersonal"]').check();
    await page.locator("dialog button[type=submit]").click();
    await page.getByRole("button", { name: /Test/ }).first().click();
    await visible(page, "个人购买需求已同步");
    await click(page, "返回个人版");
    await click(page, "品书库");
  }
  async function add(page, name) {
    await page.locator(".gallery .entry .quick-item").first().click();
    await page.locator(".batch-row [name=name]").first().fill(name);
    const saved = page.waitForResponse(
      (r) =>
        r.url() === base + "/api/personal" && r.request().method() === "POST",
    );
    await page.locator("dialog button[type=submit].primary").click();
    assert.equal((await saved).status(), 200);
    await page.keyboard.press("Escape");
  }
  // Enable sync on a device already signed in, then restore on another device.
  await phone.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "personal";
    localStorage["cmcomp.token"] = key;
  }, token);
  await phone.goto(base);
  await click(phone, "我的队伍");
  await phone.getByLabel("同步个人购买需求", { exact: true }).check();
  await visible(phone, "个人购买需求已同步");
  await phone.keyboard.press("Escape");
  await click(phone, "品书库");
  await phone.locator(".top .primary").click();
  const dialog = phone.locator("dialog[open]");
  await dialog.locator('[name="name"]').fill("Private Circle");
  await dialog.locator('[name="space"]').fill("ケ54a");
  await dialog.locator('[name="note"]').fill("仅供个人参考");
  await dialog.locator('button[type="submit"].primary').click();
  await add(phone, "Book A");
  await restore(desktop);
  await visible(desktop, "Private Circle");
  await phone.context().setOffline(true);
  await add(desktop, "Book B");
  async function editBook(page, field, value) {
    await page.locator(".gallery .entry .row").first().click();
    await page.locator("dialog [data-edit-item]").first().click();
    await page.locator('dialog [name="' + field + '"]').fill(value);
    await page.locator('dialog button[type="submit"].primary').click();
    await page.locator('dialog [data-edit-item]').first().waitFor();
    await page.keyboard.press("Escape");
  }
  await editBook(phone, "quantity", "3");
  const posted = page => page.waitForResponse(r => r.url() === base + "/api/personal" && r.request().method() === "POST" && r.ok());
  const priceSaved = posted(desktop);
  await editBook(desktop, "price", "750");
  await priceSaved;
  const remote = await api("personal", token);
  assert.deepEqual(
    remote.items.map((i) => i.name),
    ["Book A", "Book B"],
  );
  assert.ok(!JSON.stringify(remote).includes("仅供个人参考"));
  const merged = posted(phone);
  await phone.context().setOffline(false);
  await merged;
  const first = (await api("personal",token)).items[0];
  assert.deepEqual([first.price,first.quantity],[750,3]);
  await desktop.evaluate(()=>window.dispatchEvent(new Event("online")));
  await desktop.locator(".gallery .entry .row").first().click();
  await desktop.locator("dialog").getByText(/750.*×.*3/).first().waitFor();
  await click(phone, "购买清单");
  await visible(phone, "Book B");
  assert.deepEqual((await snapshot()).items, []);
  assert.deepEqual(errors, []);
});

test("队伍列表优先级可在手机修改、在另一终端排序和恢复跟随", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { api, base, member, token, snapshot, errors } = context;
  for (const [name, color] of [["Alpha", 11], ["Beta", 3]]) {
    await api("share", token, {
      event: "C109",
      source: name,
      booth: { day: 1, hall: "东1", space: name, name, color },
      items: [],
    });
  }
  async function open(width) {
    const page = await member(width);
    await page.addInitScript((key) => {
      localStorage["cmcomp.mode"] = "team";
      localStorage["cmcomp.token"] = key;
    }, token);
    await page.goto(base);
    await click(page, "队伍列表");
    await page.locator(".team-priority").first().waitFor();
    return page;
  }
  const phone = await open(390);
  const desktop = await open(1280);
  const select = (page) => page.getByLabel("Alpha · 优先级", { exact: true });
  const level = phone.getByLabel("筛选优先级");
  await level.selectOption("11");
  assert.deepEqual(await phone.locator(".mr-name").allInnerTexts(), ["Alpha"]);
  await phone.locator(".team-phases button").nth(1).click();
  assert.deepEqual(await phone.locator(".mr-name").allInnerTexts(), ["Alpha"]);
  await phone.reload();
  await click(phone, "队伍列表");
  await level.waitFor();
  assert.equal(await level.inputValue(),"11");
  await click(phone, "清除筛选");
  assert.equal(await level.inputValue(),"");
  assert.equal(await phone.locator(".mr-name").count(), 2);
  assert.equal(await select(phone).inputValue(), "");
  assert.equal(await phone.locator(".team-priority span").first().innerText(), "11");
  await click(desktop, "按优先级排序");
  assert.equal(await desktop.locator(".mr-name").first().innerText(), "Beta");
  await select(phone).selectOption("1");
  await desktop.locator('[aria-label="Alpha · 优先级"] option[value="1"]:checked').waitFor({ state: "attached" });
  assert.equal(await desktop.locator(".mr-name").first().innerText(), "Alpha");
  assert.equal((await snapshot()).booths.find((b) => b.name === "Alpha").priority, 1);
  await select(desktop).selectOption("");
  await phone.locator('[aria-label="Alpha · 优先级"] option[value=""]:checked').waitFor({ state: "attached" });
  assert.equal(await phone.locator(".team-priority span").first().innerText(), "11");
  assert.deepEqual(errors, []);
});

test("a recovered identity cannot overwrite divergent local purchases before a choice", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, token, api, code, errors } = context;
  const { recoveryLink } = await import("../src/teamEndpoint.js");
  const second = (await api("join", "", { code, nickname: "乙" })).token;
  const booths = [{ id: "b", name: "Private booth", day: 1, hall: "东1", space: "A01a" }];
  for (const [id, quantity] of [[token, 3], [second, 1]]) {
    await api("personal", id, {
      revision: 0,
      booths,
      items: [{ id: "i", boothId: "b", name: "Book", quantity, price: 100 }],
    });
  }
  const page = await member(390);
  async function restore(id) {
    await page.goto(recoveryLink(base, "C109", base, id));
    await page.locator('input[name="syncPersonal"]').check();
    await page.locator("dialog button[type=submit]").click();
    await page.locator("header .team-name").click();
  }
  await restore(token);
  await visible(page, "个人购买需求已同步");
  await page.goto("about:blank");
  await restore(second);
  await button(page, "保留本机修改").waitFor();
  assert.equal((await api("personal", second)).items[0].quantity, 1);
  await click(page, "保留本机修改");
  await visible(page, "个人购买需求已同步");
  assert.equal((await api("personal", second)).items[0].quantity, 3);
  assert.deepEqual(errors, []);
});

test("personal sync explains an outdated server and retries immediately after upgrade", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, token, errors } = context;
  const page = await member(390);
  await page.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "personal";
    localStorage["cmcomp.token"] = key;
  }, token);
  let offline = true;
  await page.route("**/api/personal", (route) =>
    offline
      ? route.fulfill({ status: 404, json: { error: "unsupported" } })
      : route.continue(),
  );
  await page.goto(base);
  await click(page, "我的队伍");
  await page.getByLabel("同步个人购买需求", { exact: true }).check();
  await visible(page, "服务器不支持个人清单同步，请升级队伍服务。");
  offline = false;
  await click(page, "立即同步");
  await visible(page, "个人购买需求已同步");
  await page.getByText(/上次同步成功/).waitFor();
  await page.getByLabel("同步个人购买需求", { exact: true }).uncheck();
  assert.equal(await button(page,"立即同步").count(), 0);
  assert.deepEqual(errors, []);
});

async function privateDevicePair(t) {
  const context = await setup(t);
  if (!context) return;
  const { base, member, token, api, errors } = context;
  const { recoveryLink } = await import("../src/teamEndpoint.js");
  await api("personal", token, {
    revision: 0,
    booths: [
      { id: "b", name: "Private booth", day: 1, hall: "东1", space: "A01a" },
    ],
    items: [{ id: "i", boothId: "b", name: "Book", quantity: 3, price: 100 }],
  });
  async function restore(width) {
    const page = await member(width);
    await page.goto(recoveryLink(base, "C109", base, token));
    await page.locator('input[name="syncPersonal"]').check();
    await page.locator("dialog button[type=submit]").click();
    await page.locator("header .team-name").click();
    await visible(page, "个人购买需求已同步");
    await click(page, "返回个人版");
    await click(page, "品书库");
    return page;
  }
  async function openItem(page) {
    await page.locator(".gallery .entry .row").first().click();
    await page.locator("dialog [data-edit-item]").first().click();
  }
  async function edit(page, field, value) {
    await openItem(page);
    await page.locator(`dialog [name="${field}"]`).fill(value);
    await page.locator('dialog button[type="submit"].primary').click();
    await page.locator("dialog [data-edit-item]").first().waitFor();
    await page.keyboard.press("Escape");
  }
  const phone = await restore(390);
  const desktop = await restore(1280);
  const isWrite = (r) =>
    r.url() === base + "/api/personal" && r.method() === "POST";
  return { ...context, phone, desktop, isWrite, edit, openItem };
}

test("conflicting offline prices preserve the other device's purchase after review", async (t) => {
  const pair = await privateDevicePair(t);
  if (!pair) return;
  const { api, token, phone, desktop, edit, openItem, isWrite, errors } = pair;
  await phone.context().setOffline(true);
  await edit(phone, "price", "650");
  await openItem(desktop);
  await desktop.locator("dialog [name=price]").fill("720");
  await desktop.locator("dialog [name=purchased]").fill("2");
  const saved = desktop.waitForResponse((r) => isWrite(r.request()) && r.ok());
  await desktop.locator('dialog button[type="submit"].primary').click();
  await saved;
  const before = await api("personal", token);
  const writes = [];
  phone.on("request", (r) => {
    if (isWrite(r)) writes.push(r.postDataJSON());
  });
  await phone.context().setOffline(false);
  await click(phone, "个人清单同步已暂停，查看冲突");
  await visible(phone, "本机 · Book · 数量 3 · 已购 2 · 单价 ¥650");
  await visible(phone, "服务器 · Book · 数量 3 · 已购 2 · 单价 ¥720");
  assert.deepEqual(writes, []);
  assert.deepEqual(await api("personal", token), before);
  await click(phone, "保留本机修改");
  await visible(phone, "个人购买需求已同步");
  assert.equal(writes.length, 1);
  const after = await api("personal", token);
  assert.deepEqual(after.items, [{ ...before.items[0], price: 650, purchased: 2 }]);
  assert.equal(after.revision, before.revision + 1);
  assert.deepEqual(errors, []);
});

test("offline demand reduction cannot overwrite purchases made on another device", async (t) => {
  const pair = await privateDevicePair(t);
  if (!pair) return;
  const { api, token, phone, desktop, isWrite, edit, openItem, errors } = pair;
  await phone.context().setOffline(true);
  await edit(phone, "quantity", "1");
  const saved = desktop.waitForResponse((r) => isWrite(r.request()) && r.ok());
  await edit(desktop, "purchased", "2");
  await saved;
  const before = await api("personal", token);
  assert.equal(before.items[0].purchased, 2);
  const writes = [];
  phone.on("request", (r) => {
    if (isWrite(r)) writes.push(r.postData());
  });
  await phone.context().setOffline(false);
  await click(phone, "个人清单同步已暂停，查看冲突");
  await visible(phone, "本机 · Book · 数量 1 · 已购 0");
  await visible(phone, "服务器 · Book · 数量 3 · 已购 2");
  phone.removeAllListeners("dialog");
  const warning = phone.waitForEvent("dialog");
  phone.once("dialog", (d) => d.dismiss());
  await click(phone, "保留本机修改");
  assert.match((await warning).message(), /减少已购数量/);
  assert.deepEqual(await api("personal", token), before);
  await click(phone, "保留服务器修改");
  await visible(phone, "个人购买需求已同步");
  await click(phone, "立即同步");
  await visible(phone, "个人购买需求已同步");
  await phone.keyboard.press("Escape");
  await openItem(phone);
  assert.equal(await phone.locator("dialog [name=quantity]").inputValue(), "3");
  assert.equal(
    await phone.locator("dialog [name=purchased]").inputValue(),
    "2",
  );
  assert.deepEqual(writes, []);
  assert.deepEqual(await api("personal", token), before);
  assert.deepEqual(errors, []);
});

for (const transport of ["BroadcastChannel", "storage"])
  test(`keeping local purchases resumes a blocked peer without a second write via ${transport}`, async (t) => {
    const context = await setup(t);
    if (!context) return;
    const { base, member, token, api, errors } = context;
    const booths = [
      { id: "b", name: "Private booth", day: 1, hall: "东1", space: "A01a" },
    ];
    const book = {
      id: "i",
      boothId: "b",
      name: "Book",
      quantity: 3,
      price: 100,
    };
    await api("personal", token, { revision: 0, booths, items: [book] });
    const first = await member(390);
    if (transport === "storage")
      await first.context().addInitScript(() => {
        Object.defineProperty(window, "BroadcastChannel", { value: undefined });
      });
    await first.addInitScript((key) => {
      localStorage["cmcomp.mode"] = "personal";
      localStorage["cmcomp.token"] = key;
    }, token);
    await first.goto(base);
    await click(first, "我的队伍");
    await first.getByLabel("同步个人购买需求", { exact: true }).check();
    await visible(first, "个人购买需求已同步");
    await first.keyboard.press("Escape");
    await click(first, "品书库");
    const browser = first.context();
    const peer = await browser.newPage();
    peer.setDefaultTimeout(7000);
    peer.on("pageerror", (error) => errors.push(error.message));
    await peer.route(
      (url) => url.origin !== base,
      (route) => route.abort(),
    );
    await peer.goto(base);
    await click(peer, "我的队伍");
    await visible(peer, "个人购买需求已同步");
    await peer.keyboard.press("Escape");

    await browser.setOffline(true);
    await first.locator(".gallery .entry .row").first().click();
    await first.locator("dialog [data-edit-item]").first().click();
    await first.locator("dialog [name=purchased]").fill("2");
    await first.locator('dialog button[type="submit"].primary').click();
    await first.locator("dialog [data-edit-item]").first().waitFor();
    await first.keyboard.press("Escape");
    await api("personal", token, {
      revision: 1,
      booths,
      items: [{ ...book, quantity: 1 }],
    });
    const writes = [];
    browser.on("request", (r) => {
      if (r.url() === base + "/api/personal" && r.method() === "POST")
        writes.push(r.postDataJSON());
    });
    await browser.setOffline(false);
    const banner = "个人清单同步已暂停，查看冲突";
    await button(first, banner).waitFor();
    await button(peer, banner).waitFor();
    assert.equal(writes.length, 0);
    await click(peer, banner);
    await button(peer, "保留本机修改").waitFor();
    await click(first, banner);
    await click(first, "保留本机修改");
    await visible(first, "个人购买需求已同步");
    await visible(peer, "个人购买需求已同步");
    assert.equal(await button(peer, "保留本机修改").count(), 0);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].items[0].purchased, 2);
    const saved = await api("personal", token);
    assert.equal(saved.revision, 3);
    assert.equal(saved.items[0].quantity, 3);
    assert.equal(saved.items[0].purchased, 2);
    assert.deepEqual(errors, []);
  });

test("a 409 during upload rechecks the purchase count and an outdated choice cannot overwrite it", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { base, member, token, api, errors } = context;
  const booths = [
    { id: "b", name: "Private booth", day: 1, hall: "东1", space: "A01a" },
  ];
  const book = { id: "i", boothId: "b", name: "Book", quantity: 3, price: 100 };
  const save = (revision, purchased) =>
    api("personal", token, {
      revision,
      booths,
      items: [{ ...book, purchased }],
    });
  await save(0, 0);
  const page = await member(390);
  await page.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "personal";
    localStorage["cmcomp.token"] = key;
  }, token);
  await page.goto(base);
  await click(page, "我的队伍");
  await page.getByLabel("同步个人购买需求", { exact: true }).check();
  await visible(page, "个人购买需求已同步");
  await page.keyboard.press("Escape");
  await click(page, "品书库");
  const writes = [];
  await page.route(base + "/api/personal", async (route) => {
    if (route.request().method() === "POST") {
      writes.push(route.request().postDataJSON());
      if (writes.length === 1) await save(1, 2);
    }
    await route.continue();
  });
  await page.locator(".gallery .entry .row").first().click();
  await page.locator("dialog [data-edit-item]").first().click();
  await page.locator("dialog [name=quantity]").fill("1");
  const rejected = page.waitForResponse(
    (r) => r.url() === base + "/api/personal" && r.status() === 409,
  );
  await page.locator('dialog button[type="submit"].primary').click();
  await rejected;
  await page.keyboard.press("Escape");
  await click(page, "个人清单同步已暂停，查看冲突");
  await visible(page, "服务器 · Book · 数量 3 · 已购 2");
  const latest = await save(2, 3);
  await click(page, "保留本机修改");
  await visible(page, "服务器 · Book · 数量 3 · 已购 3");
  await click(page, "保留服务器修改");
  await visible(page, "个人购买需求已同步");
  assert.deepEqual(await api("personal", token), latest);
  assert.equal(writes.length, 1);
  assert.ok(writes[0].instance);
  assert.deepEqual(errors, []);
});

test("conflicts on different books can keep the purchases from both devices", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { api, base, member, token, code, errors } = context;
  const { recoveryLink } = await import("../src/teamEndpoint.js");
  const second = (await api("join", "", { code, nickname: "乙" })).token;
  const booths = [
    { id: "b", name: "Private booth", day: 1, hall: "东1", space: "A01a" },
  ];
  function item(name, purchased) {
    return { id: name, name, boothId: "b", quantity: 3, price: 100, purchased };
  }
  await api("personal", token, {
    revision: 0,
    booths,
    items: [item("A", 2), item("B", 0)],
  });
  await api("personal", second, {
    revision: 0,
    booths,
    items: [item("A", 0), item("B", 3)],
  });
  const page = await member(390);
  async function restore(id) {
    await page.goto(recoveryLink(base, "C109", base, id));
    await page.locator('input[name="syncPersonal"]').check();
    await page.locator("dialog button[type=submit]").click();
    await page.locator("header .team-name").click();
  }
  await restore(token);
  await visible(page, "个人购买需求已同步");
  await page.goto("about:blank");
  await restore(second);
  const submit = button(page, "确认所选记录");
  await submit.waitFor();
  await page.getByRole("radio", { name: /本机 · A/ }).check();
  assert.ok(await submit.isDisabled());
  await page.getByRole("radio", { name: /服务器 · B/ }).check();
  await submit.click();
  await visible(page, "个人购买需求已同步");
  assert.deepEqual((await api("personal", second)).items, [
    item("A", 2),
    item("B", 3),
  ]);
  assert.deepEqual(errors, []);
});

test("after a SQLite restore overtakes the phone, a price edit cannot zero purchases", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { api, base, member, token, errors, restartWithSnapshot } = context;
  const save = (revision, price, purchased) =>
    api("personal", token, {
      revision,
      booths: [{ id: "b", name: "Booth", day: 1, hall: "东1", space: "A01a" }],
      items: [{ id: "i", boothId: "b", name: "Book", quantity: 3, price, purchased }],
    });
  await save(0, 500, 0);
  await restartWithSnapshot(false);
  await save(1, 500, 2);
  const page = await member(390);
  await page.addInitScript((key) => {
    if (location.href === "about:blank") return;
    localStorage["cmcomp.mode"] = "personal";
    localStorage["cmcomp.token"] = key;
  }, token);
  await page.goto(base);
  await click(page, "我的队伍");
  await page.getByLabel("同步个人购买需求", { exact: true }).check();
  await visible(page, "个人购买需求已同步");
  await page.keyboard.press("Escape");
  await click(page, "品书库");
  await page.context().setOffline(true);
  await page.locator(".gallery .entry .row").first().click();
  await page.locator("dialog [data-edit-item]").first().click();
  await page.locator("dialog [name=price]").fill("650");
  await page.locator('dialog button[type="submit"].primary').click();
  await page.locator("dialog [data-edit-item]").first().waitFor();
  // Discard the whole page, including all in-memory sync state.
  await page.goto("about:blank");
  await restartWithSnapshot(true);
  await save(1, 510, 0);
  const fork = await save(2, 520, 0);
  const writes = [];
  page.on("request", (request) => {
    if (request.url() === base + "/api/personal" && request.method() === "POST")
      writes.push(request.postDataJSON());
  });
  await page.context().setOffline(false);
  await page.goto(base);
  await click(page, "个人清单同步已暂停，查看冲突");
  await page.getByText(/无法确认服务器清单/).waitFor();
  await visible(page, "本机 · Book · 数量 3 · 已购 2 · 单价 ¥650");
  await visible(page, "服务器 · Book · 数量 3 · 已购 0 · 单价 ¥520");
  assert.deepEqual(writes, []);
  assert.deepEqual(await api("personal", token), fork);
  await click(page, "保留本机修改");
  await visible(page, "个人购买需求已同步");
  assert.equal(writes.length, 1);
  assert.ok(writes[0].version);
  const saved = await api("personal", token);
  assert.equal(saved.items[0].purchased, 2);
  assert.equal(saved.items[0].price, 650);
  assert.deepEqual(errors, []);
});

test("队伍社团卡片通过个人目录自动补全链接，不修改队伍记录", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { api, token, snapshot, member, base, errors } = ctx;
  const row = { name: "Team Circle", day: 1, space: "ケ54a", hall: "东1" };
  await api("booths", token, row);
  const before = await snapshot();
  const page = await member(1280);
  await mockCatalogExtension(page);
  await page.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = key;
  }, token);
  const reads = [], artwork = [];
  const art = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 180;
    canvas.height = 256;
    return canvas.toDataURL();
  });
  const pixiv = "https://www.pixiv.net/users/777";
  const x = "https://x.com/teamcircle";
  await page.route("**/api/agent/webcatalog", (route) => {
    const input = route.request().postDataJSON();
    if (input.tiles || input.action !== "mapCuts")
      return route.fulfill({ json: { status: "empty", rows: [] } });
    if (input.detailCut && !input.lookup) {
      assert.equal(input.force, true);
      artwork.push(input.spaces);
    }
    else reads.push(input.profileId || "desk");
    const profile = { ...row, webId: "12345", ...(input.detailCut && !input.lookup && { images: [art] }) };
    const rows = input.profileId
      ? [{ ...profile, socialUrls: [pixiv] }]
      : [{ ...profile, webId: "12346", space: "ケ54b" }, profile];
    return route.fulfill({ json: { status: "ready", rows } });
  });
  await page.route("**/api/agent/public-profile", (route) =>
    route.fulfill({ json: { links: [x] } }));
  await page.goto(base);
  await click(page, "队伍列表");
  const card = page.locator(".mr-name").first();
  await card.click();
  const sheet = page.locator("dialog[open].booth-sheet");
  await sheet.locator('a[href="' + x + '"]').waitFor();
  await sheet.locator('a[href="' + pixiv + '"]').waitFor();
  // The identity lookup contained no artwork. The very first open must
  // repair it, without requiring a close and reopen.
  await page.waitForFunction(() => document.querySelector(".detail img")?.naturalWidth === 180);
  assert.deepEqual(artwork, [["ケ54"]]);
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  await page.locator('.mr-pane a[href="' + x + '"]').waitFor();
  await card.click();
  await sheet.locator('a[href="' + x + '"]').waitFor();
  const refreshed = page.waitForRequest((r) =>
    r.url().endsWith("/api/agent/webcatalog") && r.postDataJSON().profileId === "12345"
  );
  await sheet.locator(".mr-refresh-links").click();
  await refreshed;
  await sheet.locator(".mr-refresh-links:enabled").waitFor();
  assert.deepEqual(reads, ["desk", "12345", "12345"]);
  assert.deepEqual(artwork, [["ケ54"], ["ケ54"]]);
  // Reload clears in-memory request coalescing. The team map should use
  // the saved personal identity and links without a second desk lookup.
  await page.reload();
  const inspected = page.waitForRequest((r) =>
    r.url().endsWith("/api/agent/webcatalog") && r.postDataJSON().profileId === "12345"
  );
  await searchMapByTouch(page, row.space);
  await inspected;
  await page.locator('.cv-info .cv-circle a[href="' + x + '"]').waitFor();
  assert.deepEqual(reads, ["desk", "12345", "12345", "12345"]);
  assert.deepEqual((await snapshot()).booths, before.booths);
  assert.deepEqual(errors, []);
});

test("队伍卡片按宽度并排，只能撤回自己的分享、独立订单和空摊位", async (t) => {
  const context = await setup(t);
  if (!context) return;
  const { api, base, member, token, code, snapshot, errors } = context;
  const peer = (await api("join", "", { code, nickname: "乙" })).token;
  const booth = { day: 1, hall: "东1", name: "共同摊位", space: "A01a" };
  for (const key of [token, peer])
    await api("share", key, {
      event: "C109",
      booth: { ...booth, id: "local" },
      source: "local",
      items: [
        {
          id: "same",
          name: key === token ? "我的分享" : "队友分享",
          price: 500,
          quantity: 1,
        },
      ],
    });
  const boothId = (await snapshot()).booths[0].id;
  await api("items", token, { boothId, name: "我的独立订单", price: 300 });
  await api("items", peer, { boothId, name: "队友订单", price: 400 });
  const empty = await api("booths", token, {
    ...booth,
    name: "我的空摊位",
    space: "A02a",
  });
  for (let i = 3; i <= 7; i++)
    await api("booths", peer, {
      ...booth,
      name: "队友摊位" + i,
      space: "A0" + i + "a",
    });
  const deleteEmpty = (id, key) =>
    fetch(base + "/api/empty-booths/" + id, {
      method: "DELETE",
      headers: { Authorization: "Bearer " + key },
    });
  assert.equal((await deleteEmpty(empty.id, peer)).status, 409);
  const page = await member(1280);
  await page.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = key;
  }, token);
  await page.goto(base);
  await click(page, "队伍列表");
  const cards = page.locator(".team-list .mr-story");
  const card = (name) =>
    page.locator(`.team-list .mr-story[aria-label="${name}"]`);
  const shared = card(booth.name);
  await shared.waitFor();
  for (const [width, columns] of [
    [320, 1],
    [390, 1],
    [768, 2],
    [900, 2],
    [1280, 3],
    [1600, 4],
  ]) {
    await page.setViewportSize({ width, height: 850 });
    const layout = await cards.evaluateAll((nodes) => ({
      firstRow: nodes.filter((n) => n.offsetTop === nodes[0].offsetTop).length,
      overflow: nodes.some(
        (n) =>
          n.scrollWidth > n.clientWidth + 1 ||
          n.getBoundingClientRect().right > innerWidth,
      ),
    }));
    assert.deepEqual(
      layout,
      { firstRow: columns, overflow: false },
      String(width),
    );
  }
  for (let i = 0; i < 6; i++) await click(page, "下一家");
  await page
    .locator(
      '.team-list .mr-story[aria-current="true"][aria-label="队友摊位7"]',
    )
    .waitFor();
  assert.equal(await card("队友摊位3").locator(".team-withdraw").count(), 0);
  assert.equal(await shared.locator(".team-remove-item").count(), 1);
  await click(shared, "移出队伍列表");
  await shared.locator(".team-withdraw").waitFor({ state: "detached" });
  const left = await snapshot();
  assert.deepEqual(
    left.items.map((i) => i.name).sort(),
    ["我的独立订单", "队友分享", "队友订单"].sort(),
  );
  assert.equal(left.shares.length, 1);
  assert.notEqual(left.shares[0].memberId, left.me.id);
  await click(shared, "移出队伍列表 · 我的独立订单");
  await shared.locator(".team-remove-item").waitFor({ state: "detached" });
  assert.deepEqual(
    (await snapshot()).items.map((i) => i.name),
    ["队友分享", "队友订单"],
  );
  await click(card(empty.name), "移出队伍列表");
  await card(empty.name).waitFor({ state: "detached" });
  assert.ok(!(await snapshot()).booths.some((b) => b.id === empty.id));
  const raced = await api("booths", token, {
    ...booth,
    name: "新增订单",
    space: "A08a",
  });
  await api("items", peer, { boothId: raced.id, name: "刚添加的订单" });
  assert.equal((await deleteEmpty(raced.id, token)).status, 409);
  assert.ok((await snapshot()).items.some((i) => i.boothId === raced.id));
  assert.deepEqual(errors, []);
});

test("队伍地图沿用个人目录，空桌和邻侧可加载，只有提交订单才新增队伍摊位", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { api, token, snapshot, member, base, errors } = ctx;
  await api("booths", token, { name: "Team A", day: 1, space: "ケ54a", hall: "东1" });
  const before = await snapshot();
  const page = await member(390);
  await mockCatalogExtension(page);
  await page.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = key;
  }, token);
  const image = "data:image/png;base64," +
    (await readFile(new URL("../public/icon-180.png", import.meta.url))).toString("base64");
  const desks = new Set();
  const favorites = [];
  await page.route("**/api/agent/webcatalog", (route) => {
    const input = route.request().postDataJSON();
    if (input.action === "favorite") {
      favorites.push(input);
      return route.fulfill({ json: { ...input, marked: true, circleNote: input.circleNote || "" } });
    }
    const rows = [];
    if (input.action === "mapCuts" && !input.profileId && !input.lookup) {
      for (const code of input.spaces || []) desks.add(code);
      for (const [space, name, webId] of [
        ["ケ54a", "Team A", "501"],
        ["ケ54b", "Local B", "502"],
        ["ケ55ab", "Local AB", "503"],
      ]) {
        if (input.spaces?.includes(space.slice(0, 3)))
          rows.push({ day: 1, space, name, webId, favoriteColor: 0,
            images: space.endsWith("ab") ? [image, image] : [image] });
      }
    }
    return route.fulfill({ json: { status: "ready", rows } });
  });
  await page.goto(base);
  await searchMapByTouch(page, "ケ54");
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".atlas-photo img")].filter((i) => i.naturalWidth).length === 4);
  assert.ok(desks.has("ケ55"));
  assert.equal(await page.locator(".atlas-photo img[alt='Team A']").count(), 1);
  assert.deepEqual((await snapshot()).booths, before.booths);
  const filters = page.locator(".walk-filters");
  await page.locator(".walk-filter-toggle").tap();
  await click(filters, "队伍摊位");
  await click(filters, "查看地图");
  assert.equal(await page.locator(".atlas-photo img").count(), 1);
  await page.locator(".walk-filter-toggle").tap();
  await click(filters, "清除筛选");
  await click(filters, "查看地图");
  assert.equal(await page.locator(".atlas-photo img").count(), 4);
  await searchMapByTouch(page, "ケ54b");
  const neighbor = page.locator('.cv-circle[aria-label="Local B"]');
  const dialog = page.locator("dialog[open]");
  await neighbor.locator("button[title]").filter({ hasText: "收藏色" }).tap();
  await dialog.getByRole("button", { name: "收藏色 6", exact: true }).tap();
  await dialog.locator('[name="circleNote"]').fill("Private memo");
  await dialog.locator("button.primary").last().tap();
  await dialog.waitFor({ state: "hidden" });
  await page.getByText(/正在同步 .* 个 Circle.ms 收藏/).waitFor({ state: "hidden" });
  await neighbor.locator("button").first().tap();
  await dialog.getByRole("heading", { name: "Local B" }).waitFor();
  await page.keyboard.press("Escape");
  await neighbor.locator("[data-add-item]").tap();
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual((await snapshot()).booths, before.booths);
  await neighbor.locator("[data-add-item]").tap();
  await dialog.locator('[name="name"]').first().fill("Book B");
  assert.deepEqual((await snapshot()).booths, before.booths);
  await dialog.locator("button.primary").last().tap();
  await dialog.waitFor({ state: "hidden" });
  const after = await snapshot();
  assert.equal(after.booths.length, 2);
  assert.equal(after.items[0].boothId, after.booths.find((b) => b.name === "Local B").id);
  assert.equal(JSON.stringify(after).includes("Private memo"), false);
  assert.deepEqual(favorites.map(({ webId, color }) => [webId, color]), [["502", 6]]);
  await page.setViewportSize({ width: 1280, height: 850 });
  await click(page, "个人版");
  await page.locator(".atlas-photo img[alt='Local B']").waitFor();
  await click(page, "队伍列表");
  await click(page, "摊位地图");
  await page.locator(".atlas-photo img[alt='Local B']").waitFor();
  assert.equal(await page.locator(".atlas-photo img").count(), 4);
  assert.deepEqual(errors, []);
});

for (const mode of ["personal", "team"]) {
  test(mode + " 企业地图从主图直读坐标、分馆跳转、定位、下单并从缓存恢复", async (t) => {
    const ctx = await setup(t);
    if (!ctx) return;
    const { base, member, token, errors, snapshot } = ctx;
    const page = await member(390);
    await mockCatalogExtension(page);
    await page.addInitScript(({ mode, token }) => {
      localStorage["cmcomp.mode"] = mode;
      localStorage["cmcomp.token"] = token;
    }, { mode, token });
    const companies = [
      { boothId: "81", name: "West Demo", hall: "西3·4", space: "1111", rect: [26, 75, 30, 79] },
      { boothId: "82", name: "South Demo", hall: "南3·4", space: "2121", rect: [31, 25, 36, 31] },
    ];
    let calls = 0;
    await page.route("**/api/agent/webcatalog", (route) => {
      if (route.request().postDataJSON().action !== "companies")
        return route.fulfill({ json: { status: "idle", rows: [] } });
      calls++;
      return route.fulfill({ json: calls > 1 ? { status: "timeout" } : {
        status: "ready", total: 2, more: false, rows: companies.map((b) => ({
          ...b, thumbnailUrl: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
        })),
      } });
    });
    await page.goto(base);
    await page.locator(".cv-company").first().tap();
    await page.locator(".atlas-load").filter({ hasText: "企业摊位置示意图" }).waitFor();
    assert.equal(calls, 1);
    const tab = button(page.locator(".top .days"), "企业摊");
    await tab.tap();
    await page.locator(".company-maps button").last().tap();
    await page.locator('.cv-company[aria-pressed="true"]').filter({ hasText: "南" }).waitFor();
    await tab.tap();
    await page.locator(".company-grid article").filter({ hasText: "West Demo" })
      .getByTitle("地图定位").tap();
    await page.locator(".cv-circle").filter({ hasText: "West Demo" }).waitFor();
    await page.waitForFunction(() => document.querySelector('.atlas-photo img[alt="West Demo"]')?.naturalWidth);
    assert.equal((await snapshot()).booths.length, 0);
    await page.locator(".cv-circle [data-add-item]").tap();
    const dialog = page.locator("dialog[open]");
    await dialog.locator('[name="name"]').first().fill("Gift");
    await dialog.locator("button.primary").last().tap();
    await dialog.waitFor({ state: "hidden" });
    await page.locator(".cv-circle").getByText("Gift", { exact: true }).first().waitFor();
    const state = await snapshot();
    assert.equal(state.booths.length, mode === "team" ? 1 : 0);
    if (mode === "team") {
      assert.equal(state.items[0].boothId, state.booths[0].id);
      assert.equal(state.booths[0].space, "1111");
    }
    await page.reload();
    await page.waitForFunction(() => document.querySelector('.atlas-photo img[alt="West Demo"]')?.naturalWidth);
    await searchMapByTouch(page, "2121");
    await page.locator(".cv-circle").filter({ hasText: "South Demo" }).waitFor();
    assert.deepEqual(errors, []);
  });
}

test("无坐标时企业地图提供对应展馆的官方手册", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const page = await ctx.member(390);
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", (r) =>
    r.fulfill({ json: { status: "empty", rows: [] } }));
  await page.goto(ctx.base);
  for (const [index, number] of [[0, 10], [1, 12]]) {
    await page.locator(".cv-company").nth(index).tap();
    const fallback = page.locator(".atlas-load").filter({ hasText: "暂无企业摊坐标" });
    await fallback.locator('a[href$=".pdf#page=' + number + '"]').waitFor();
    assert.equal(await page.locator(".atlas-tile").count(), 0);
  }
  assert.deepEqual(ctx.errors, []);
});

test("队伍模式预缓存官网社团只写入本机个人目录", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { api, app, base, member, token, snapshot, errors } = ctx;
  await api("booths", token, {
    day: 1, hall: "西3·4", name: "Team booth", space: "1111",
  });
  const before = await snapshot();
  const page = await member(390);
  await page.addInitScript((key) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = key;
    localStorage["cmcomp.cards"] = "list";
  }, token);
  await mockCatalogExtension(page);
  await page.route("**/api/agent/webcatalog", (route) => {
    const input = route.request().postDataJSON();
    if (!input.directory || input.action !== "search")
      return route.fulfill({ json: { status: "idle", rows: [] } });
    return route.fulfill({
      json: {
        status: "ready", url: input.directoryUrl, more: false, visibleIds: ["551113"],
        rows: [{ webId: "551113", name: "Private circle", day: 1, space: "ア13b" }],
      },
    });
  });
  await page.goto(base);
  await click(page, "队伍列表");
  await visible(page, "Team booth");
  const writes = [];
  app.on("request", (req) => {
    if (req.method !== "GET") writes.push(req.method + " " + req.url);
  });
  await click(page, "本地设置");
  await page.getByRole("tab", { name: "缓存" }).click();
  await click(page, "预缓存社团资料");
  await visible(page, "本机已有 1 个官网社团");
  await page.reload();
  await click(page, "个人版");
  await page.context().setOffline(true);
  await click(page, "社团列表");
  await visible(page.locator(".directory article"), "Private circle");
  assert.deepEqual(writes, []);
  assert.deepEqual((await snapshot()).booths, before.booths);
  assert.deepEqual(errors, []);
});

test("队伍地图保留个人待购、合并同桌、去重本人分享，个人操作不改队伍", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { api, token, snapshot, member, base, errors } = ctx;
  const page = await member(390);
  const booth = { name: "Mixed", day: 1, hall: "东1", space: "ケ54a", id: "mine" };
  const shared = { id: "sent", name: "Shared book", price: 500, quantity: 1 };
  await api("share", token, { event: "C109", source: booth.id, booth, items: [shared] });
  const teamId = (await snapshot()).booths[0].id;
  await api("items", token, { boothId: teamId, name: "Team gift", price: 200, quantity: 1 });
  const before = await snapshot();
  await page.goto(base);
  await page.locator(".cv-find").waitFor();
  await page.evaluate(async ({ token, booth, shared }) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = token;
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("cmcomp-personal");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction("workspace", "readwrite");
    tx.objectStore("workspace").put({
      event: "C109", maps: {},
      booths: [booth, { ...booth, id: "local-b", name: "Private B", space: "ケ54b" },
        { ...booth, id: "tomorrow", day: 2 }],
      items: [
        { ...shared, requesterId: "self", boothId: "mine" },
        { ...shared, id: "private", requesterId: "self", boothId: "mine", name: "Private A", quantity: 3, purchased: 1 },
        { ...shared, id: "private-b", requesterId: "self", boothId: "local-b", name: "Book B" },
        { ...shared, id: "later", requesterId: "self", boothId: "tomorrow", name: "Day two" },
      ],
    }, "C109");
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, { token, booth, shared });
  await page.reload();
  await page.locator(".walk-filter-toggle").tap();
  await click(page.locator(".walk-groups"), "待购");
  await click(page.locator(".walk-filters"), "查看地图");
  await searchMapByTouch(page, "ケ54");
  const a = page.locator('.cv-circle[aria-label="Mixed"]');
  const b = page.locator('.cv-circle[aria-label="Private B"]');
  await a.getByText("Private A", { exact: true }).waitFor();
  await b.getByText("Book B", { exact: true }).waitFor();
  assert.equal(await a.locator(".item").count(), 3);
  assert.equal(await a.getByText("Shared book", { exact: true }).count(), 1);
  assert.equal(await page.locator(".cv-info").getByText("Day two").count(), 0);
  const item = a.locator(".item").filter({ hasText: "Private A" });
  await item.locator(".line-check").tap();
  await item.locator('.line-check[aria-pressed="true"]').waitFor();
  await item.locator(".line-check").tap();
  await item.locator('.line-check[aria-pressed="mixed"]').waitFor();
  await item.locator("[data-edit-item]").tap();
  const dialog = page.locator("dialog[open]");
  await dialog.locator('[name="name"]').fill("Edited private");
  await dialog.locator('button.primary[type="submit"]').tap();
  await a.getByText("Edited private", { exact: true }).waitFor();
  await a.locator(":scope > button").first().tap();
  await dialog.locator(".item").getByText("Edited private", { exact: true }).waitFor();
  assert.equal(await dialog.locator(".item").count(), 3);
  await page.keyboard.press("Escape");
  await b.locator("[data-add-item]").tap();
  await dialog.locator('[name="name"]').fill("Second private B");
  await button(dialog, "保存到队伍清单").waitFor();
  await button(dialog, "保存到个人清单").tap();
  const added = b.locator(".item").filter({ hasText: "Second private B" });
  await added.locator("[data-edit-item]").tap();
  await click(dialog, "删除物品");
  await added.waitFor({ state: "detached" });
  assert.equal(await b.locator(".item").count(), 1);
  await b.locator(".line-check").tap();
  await b.locator('.line-check[aria-pressed="true"]').waitFor();
  await page.reload();
  await searchMapByTouch(page, "ケ54");
  await a.getByText("Edited private", { exact: true }).waitFor();
  await b.locator('.line-check[aria-pressed="true"]').waitFor();
  const after = await snapshot();
  assert.deepEqual(after.items, before.items);
  assert.deepEqual(after.booths, before.booths);
  assert.deepEqual(errors, []);
});

test("队伍全屏地图直接操作同名需求，清单可按需求人查找并在关闭后保留地图", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { api, token, code, snapshot, member, base, errors } = ctx;
  const { atlasKey } = await import("../src/mapScene.js");
  const { desks } = await import("../src/venueData.js");
  const peer = await api("join", "", { code, nickname: "乙" });
  const { id } = await api("booths", token, {
    name: "Map A", day: 1, hall: "东1", space: "ケ54a",
  });
  const item = { boothId: id, name: "新刊", price: 500, quantity: 1 };
  await api("items", token, item);
  await api("items", peer.token, { ...item, quantity: 2 });
  const page = await member(390);
  await page.addInitScript(([token, key, { x, y, floor }]) => {
    localStorage["cmcomp.detailLog"] = "1";
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = token;
    localStorage[key] = JSON.stringify({ x, y, floor, k: 1.5 });
  }, [token, atlasKey("C109", 1, false), desks.get("ケ54")]);
  await page.goto(base);
  // Both a wide touch tablet and a narrow phone should fit both requesters
  // without clipping, while keeping a separate usable drag target.
  async function checkCompactCard() {
    const card = page.locator(".live-order");
    await card.locator(".live-move").tap({ trial: true });
    const { width, height, handle, rows, clipped } = await card.evaluate((el) => {
      const list = el.querySelector(".live-rows");
      return {
        width: el.offsetWidth,
        height: el.offsetHeight,
        handle: el.querySelector(".live-move").offsetWidth,
        rows: list.childElementCount,
        clipped: list.scrollHeight > list.clientHeight || list.scrollWidth > list.clientWidth,
      };
    });
    assert.ok(width <= 96 && height <= 56, JSON.stringify({ width, height }));
    assert.ok(handle >= 24);
    assert.equal(rows, 2);
    assert.equal(clipped, false);
  }
  await page.setViewportSize({ width: 850, height: 1024 });
  await checkCompactCard();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".cv-expand").tap();
  const map = page.locator(".map-shell.expanded");
  const label = map.locator(".atlas-purchase");
  await label.waitFor();
  await checkCompactCard();
  const content = await label.getAttribute("aria-description");
  assert.match(content, /甲 · 新刊 ×1/);
  assert.match(content, /乙 · 新刊 ×2/);
  const handle = map.locator(".live-move");
  await handle.tap({trial:true});
  const box = await handle.boundingBox();
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const client = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) => client.send("Input.dispatchTouchEvent", { type, touchPoints });
  await touch("touchStart", point);
  await touch("touchMove", { x: point.x, y: point.y + 120 });
  await map.locator(".live-drag").waitFor();
  await touch("touchEnd");
  await map.locator(".live-drag").waitFor({state:"detached"});
  const moved = await handle.boundingBox();
  assert.ok(moved.y > box.y + 80);
  // Wait for the asynchronous IndexedDB write before reloading the webview.
  const readLog = async (event) => {
    const open = indexedDB.open("cmcomp-detail-log");
    const db = await new Promise(resolve => { open.onsuccess = () => resolve(open.result); });
    const read = db.transaction("events").objectStore("events").getAll();
    const rows = await new Promise(resolve => { read.onsuccess = () => resolve(read.result); });
    db.close();
    return event ? rows.some(row => row.event === event) : rows;
  };
  await page.waitForFunction(readLog, "map.drag");
  assert.equal(await map.locator(".cv-info").count(), 0);
  await page.reload();
  await page.locator(".cv-expand").tap();
  await handle.tap({trial:true});
  assert.ok(Math.abs((await handle.boundingBox()).y - moved.y) < 2);
  await label.tap();
  const sheet = map.locator(".cv-info");
  const mine = sheet.locator(".item").filter({ hasText: "甲" });
  await mine.locator(".line-check").tap();
  await mine.locator('[aria-pressed="true"]').waitFor();
  const other = sheet.locator(".item").filter({ hasText: "乙" });
  await other.locator("[data-edit-item]").tap();
  const dialog = page.locator("dialog[open]");
  await dialog.locator('[name="purchased"]').fill("1");
  await dialog.locator("button.primary[type=submit]").tap();
  await other.getByText(/已购\s*1\/2/).waitFor();
  await sheet.locator("[data-add-item]").tap();
  await dialog.locator('[name="name"]').fill("挂件");
  await dialog.locator("button.primary[type=submit]").tap();
  await sheet.locator(".item").getByText("挂件").waitFor();
  await sheet.locator(".close-desk").tap();
  await label.locator('.live-row[data-done]').filter({hasText:/甲.*1\/1/}).waitFor();
  await label.locator('.live-row').filter({hasText:/乙.*1\/2/}).waitFor();
  await page.setViewportSize({ width: 690, height: 829 });
  await map.locator(".map-checklist-toggle").tap();
  const panel = map.locator(".map-checklist");
  await panel.locator("input").fill("乙");
  await button(panel, "仅看待购").tap();
  const order = panel.locator(".map-order");
  assert.match(await order.innerText(), /乙.*1\/2/);
  assert.doesNotMatch(await order.innerText(), /甲.*新刊/);
  await order.tap();
  await dialog.locator(".item").getByText("挂件").waitFor();
  await dialog.locator(".dialogtitle button").tap();
  await panel.locator(".atlas-header button").tap();
  await map.waitFor();
  assert.deepEqual((await snapshot()).items.map((i) => i.purchased ?? 0).sort(), [0, 1, 1]);
  const log = await page.evaluate(readLog);
  for (const event of ["map.drag", "map.open", "purchase.toggle", "purchase.save", "map.checklist"])
    assert.ok(log.some(row => row.event === event), event);
  assert.doesNotMatch(JSON.stringify(log), /挂件|新刊|Map A/);
  assert.ok(!JSON.stringify(log).includes(token));
  assert.deepEqual(errors, []);
});

test("密集全屏地图保留所有购买卡片，滚动到最后一张可直接操作", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { api, token, member, base, errors } = ctx;
  const { atlasKey } = await import("../src/mapScene.js");
  const { desks } = await import("../src/venueData.js");
  const spaces = Array.from({ length: 26 }, (_, i) => "ケ" + (31 + i) + "a");
  for (const space of spaces) {
    const { id } = await api("booths", token, {
      name: "Circle " + space, day: 1, hall: "东1", space,
    });
    await api("items", token, { boothId: id, name: "Book " + space, price: 500, quantity: 1 });
  }
  const page = await member(320);
  await page.addInitScript(([token, key, { x, y, floor }]) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = token;
    localStorage[key] = JSON.stringify({ x, y, floor, k: 2 });
  }, [token, atlasKey("C109", 1, false), desks.get("ケ44")]);
  await page.goto(base);
  await page.locator(".cv-expand").tap();
  const map = page.locator(".map-shell.expanded");
  const last = map.locator(".live-dock .atlas-purchase").last();
  await last.tap({trial:true});
  const cards = map.locator(".atlas-purchase strong");
  assert.deepEqual((await cards.allTextContents()).sort(), spaces);
  const space = await last.locator("strong").textContent();
  await last.tap();
  await map.locator(".cv-info .item").getByText("Book " + space).waitFor();
  assert.deepEqual(errors, []);
});

test("触屏地图长品名与多行清单自动滚动，减少动态效果时停止", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { api, token, member, base, errors } = ctx;
  const { atlasKey } = await import("../src/mapScene.js");
  const { desks } = await import("../src/venueData.js");
  const { id } = await api("booths", token, {
    name: "Map A", day: 1, hall: "东1", space: "ケ54a",
  });
  for (let i = 0; i < 14; i++) {
    await api("items", token, {
      boothId: id, name: "特装版限定套组附带插图明信片与赠品 " + i, price: 500, quantity: 1,
    });
  }
  const page = await member(390);
  await page.addInitScript(([token, key, { x, y, floor }]) => {
    localStorage["cmcomp.mode"] = "team";
    localStorage["cmcomp.token"] = token;
    localStorage[key] = JSON.stringify({ x, y, floor, k: 1.5 });
  }, [token, atlasKey("C109", 1, false), desks.get("ケ54")]);
  await page.goto(base);
  const offsets = () => {
    const list = document.querySelector(".atlas-purchase .live-rows");
    return [list.querySelector(".live-row > span").scrollLeft, list.scrollTop];
  };
  await page.locator(".atlas-purchase .live-rows").waitFor();
  await page.waitForFunction(() => {
    const list = document.querySelector(".atlas-purchase .live-rows");
    return list?.scrollTop > 2 && list.querySelector(".live-row > span").scrollLeft > 2;
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const stopped = await page.evaluate(offsets);
  await page.waitForTimeout(400);
  assert.deepEqual(await page.evaluate(offsets), stopped);
  assert.deepEqual(errors, []);
});

test("地图轻触只开社团详情，不能穿透到加入队伍列表按钮", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { member, base, token, snapshot, errors } = ctx;
  const { atlasKey } = await import("../src/mapScene.js");
  const { desks } = await import("../src/venueData.js");
  const page = await member(390);
  await page.goto(base);
  await page.locator(".cv-find").waitFor();
  await page.evaluate(async ([token, key, { x, y, floor }]) => {
    localStorage["cmcomp.mode"] = "personal";
    localStorage["cmcomp.token"] = token;
    localStorage[key] = JSON.stringify({ x, y, floor, k: 76 });
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("cmcomp-personal");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction("workspace", "readwrite");
    tx.objectStore("workspace").put({
      event: "C109", maps: {}, items: [],
      booths: [{ id: "mine", name: "Local A", day: 1, hall: "东1",
        space: "ケ54a", webId: "987", marked: true }],
    }, "C109");
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, [token, atlasKey("C109", 1, false), desks.get("ケ54")]);
  const shares = [];
  page.on("request", (r) => {
    if (r.url() === base + "/api/share" && r.method() === "POST") shares.push(r);
  });
  await page.reload();
  const slot = page.locator('.atlas-slot[data-side="a"]').first();
  const dialog = page.locator("dialog[open].booth-sheet");
  const join = button(dialog, "加入队伍列表");
  // Measure the real action first so the map tap lands directly beneath it.
  await page.locator("#map-list .entry .row").filter({ hasText: "Local A" }).evaluate(el => el.click());
  await join.waitFor();
  const action = await join.boundingBox();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await slot.waitFor();
  const box = await slot.boundingBox();
  const x = box.x + box.width / 2, y = action.y + action.height / 2;
  assert.ok(y > box.y && y < box.y + box.height);
  await page.touchscreen.tap(x, y);
  await dialog.getByRole("heading", { name: "Local A" }).waitFor();
  assert.equal(await page.locator(".bar nav .current").innerText(), "摊位地图");
  assert.equal(await dialog.locator(".share-toggle").getAttribute("aria-pressed"), "false");
  assert.equal(shares.length, 0);
  assert.deepEqual((await snapshot()).booths, []);
  await join.tap();
  await button(dialog, "移出队伍列表").waitFor();
  assert.equal(shares.length, 1);
  const after = await snapshot();
  assert.deepEqual(after.booths.map(b => b.name), ["Local A"]);
  await page.keyboard.press("Escape");
  await click(page, "队伍列表");
  await click(page, "摊位地图");
  const teamBox = await slot.boundingBox();
  await page.touchscreen.tap(teamBox.x + teamBox.width / 2, teamBox.y + teamBox.height / 2);
  await dialog.getByRole("heading", { name: "Local A" }).waitFor();
  assert.equal(await page.locator(".bar nav .current").innerText(), "摊位地图");
  assert.deepEqual((await snapshot()).booths, after.booths);
  assert.deepEqual((await snapshot()).items, after.items);
  assert.deepEqual(errors, []);
});
