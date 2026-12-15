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

test("手机邀请入队、跨成员推送、离线重连、同步个人需求和退出", async (t) => {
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
  async function member(width) {
    const page = await browser.newPage({
      viewport: { width, height: 850 },
      serviceWorkers: "block",
      locale: "zh-CN",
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
  const { id } = await api("booths", token, {
    day: 1,
    hall: "西3·4",
    name: "Example 1111",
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
  await click(guest, "更多");
  await click(guest, "企业摊");
  await guest.getByPlaceholder("企业名称或摊位号").fill("Example 1111");
  async function addItem(name) {
    await guest.getByPlaceholder("物品名称").first().fill(name);
    await click(guest, "全部添加到清单");
    await visible(guest.locator("dialog"), name);
  }
  await click(guest, "添加物品");
  const purchaseDay = guest.getByLabel("购买日期");
  await purchaseDay.selectOption("2");
  assert.match(
    await guest.locator('select[name="boothId"]').inputValue(),
    /^corp-2-/,
  );
  await purchaseDay.selectOption("1");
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
  await visible(guest, "Example 1111");
  assert.equal(await guest.locator(".share-toggle").count(), 0);
  assert.deepEqual(errors, []);
});
