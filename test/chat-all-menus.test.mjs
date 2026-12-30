import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.mjs";

test("Mac chat updates all marked menus only after approving the proposed changes", async (t) => {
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
    viewport: { width: 1030, height: 865 },
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(4500);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.cmcompNativeLinks = true;
    window.cmcompMacBridgeVersion = 2;
    localStorage["cmcomp.agent"] = JSON.stringify({
      base: "https://ollama.com/v1",
      model: "glm-5.3-flash",
      key: "fixture",
    });
    window.webkit = {
      messageHandlers: {
        cmcompSession: {
          postMessage: async ({ slot, input }) => {
            if (slot !== "profile" || !input.timeline)
              return { error: "wrong slot" };
            return {
              feed: [
                {
                  menuUrl: "https://x.com/" + input.handle + "/status/123",
                  text: "C109 お品書き",
                  images: ["https://pbs.twimg.com/media/" + input.handle, "https://pbs.twimg.com/media/second_" + input.handle],
                },
              ],
            };
          },
        },
      },
    };
  });
  const requests = [];
  await page.route("https://pbs.twimg.com/**", (r) =>
    r.fulfill({
      headers: { "access-control-allow-origin": "*" },
      contentType: "image/jpeg",
      body: "test",
    }),
  );
  await page.route("**/api/agent/chat", (r) => {
    const { messages, tools } = r.request().postDataJSON();
    const reply = (name, args) =>
      r.fulfill({
        json: {
          message: {
            role: "assistant",
            tool_calls: [
              {
                id: name,
                type: "function",
                function: { name, arguments: JSON.stringify(args) },
              },
            ],
          },
        },
      });
    if (
      messages.at(-1)?.role === "tool" &&
      messages.at(-1).tool_call_id === "last_menu_results"
    ) {
      const { results } = JSON.parse(messages.at(-1).content);
      return r.fulfill({
        json: {
          message: {
            role: "assistant",
            content: "上次原帖 " + results[0].candidates[0].url,
          },
        },
      });
    }
    if (tools?.some((t) => t.function.name === "find_group_menus")) {
      if (messages.at(-1).content.includes("上次"))
        return reply("last_menu_results", { query: "Circle a" });
      if (messages.at(-1).content.includes("只查"))
        return reply("find_group_menus", { allMarked: true });
      requests.push("group");
      return reply("find_group_menus", { allMarked: true, apply: true });
    }
    if (messages.length === 1)
      return r.fulfill({ json: { text: "MENU | C109 | 价格表" } });
    if (messages.length === 2) {
      const handle = JSON.parse(messages[1].content).x.split("/").at(-1);
      requests.push(handle);
      return reply("read_x_timeline", { handle });
    }
    if (messages.length === 4) return reply("inspect_image", { id: "img1" });
    // On the second, read-only pass the model hesitates despite the
    // linked author's explicit caption and the independently read image.
    const preview = requests.filter((v) => v === "circle_a").length > 1;
    if (preview && messages.length === 6) return reply("inspect_image", { id: "img2" });
    const text = JSON.stringify({
      matches: preview ? [] : ["img1"],
      review: preview ? ["img1", "img2"] : [],
      reason: "C109",
    });
    return r.fulfill({
      json: { text, message: { role: "assistant", content: text } },
    });
  });
  await page.goto(base);
  await page.locator(".cv-find").waitFor();
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("cmcomp-personal", 1);
        request.onsuccess = () => {
          const tx = request.result.transaction("workspace", "readwrite");
          tx.objectStore("workspace").put(
            {
              event: "C109",
              items: [],
              maps: {},
              booths: ["a", "b", "c"].map((side) => ({
                id: side,
                name: "Circle " + side,
                space: "ケ54" + side,
                hall: "东1",
                day: 1,
                marked: side !== "c",
                socialUrl: "https://x.com/circle_" + side,
                socialUrls: [
                  "https://very-long-profile-host.example.org/" + side,
                ],
                menuUrl: "",
                imageUrl: "",
              })),
            },
            "C109",
          );
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
        };
        request.onerror = () => reject(request.error);
      }),
  );
  await page.reload();
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();

  await page.locator('button[aria-label="品书助手"]').click();
  await page.getByLabel("向品书助手提问").fill("更新一下我所有标记社团的品书");
  await button("发送问题").click();
  assert.equal(await button("开始查找").count(), 0);
  const confirm = button("确认修改");
  await confirm.waitFor();
  assert.deepEqual(requests, ["group", "circle_a", "circle_b"]);
  assert.equal(
    await page.locator('.ac-menu-links a[href*="pbs.twimg.com"]').count(),
    2,
  );
  assert.equal(
    await page.locator('.ac-menu-links a[href*="x.com/"]').count(),
    2,
  );
  const preview = await page.locator(".ac-review").innerText();
  assert.match(preview, /circle_a\/status\/123/);
  assert.match(preview, /circle_b\/status\/123/);
  const saved = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          const req = indexedDB.open("cmcomp-personal", 1);
          req.onsuccess = () => {
            const get = req.result
              .transaction("workspace")
              .objectStore("workspace")
              .get("C109");
            get.onsuccess = () =>
              resolve(get.result.booths.map((b) => b.menuUrl));
          };
        }),
    );
  assert.deepEqual(await saved(), ["", "", ""]);
  await confirm.click();
  await page.getByText(/已更新 2 个社团/).waitFor();
  assert.deepEqual(await saved(), [
    "https://x.com/circle_a/status/123",
    "https://x.com/circle_b/status/123",
    "",
  ]);
  const send = async (text) => {
    await page.getByLabel("向品书助手提问").fill(text);
    await button("发送问题").click();
  };
  await send("上次 Circle a 的原帖是什么？");
  await page.getByText("上次原帖 https://x.com/circle_a/status/123").waitFor();
  assert.deepEqual(requests, ["group", "circle_a", "circle_b"]);
  await send("只查收藏社团品书");
  await page.getByText(/未写入。/).waitFor();
  assert.equal(await page.locator(".ac-review").count(), 0);
  assert.equal(await page.locator(".ac-menu-links").count(), 6);
  assert.deepEqual(await page.locator(".ac-menus").last().locator(".ac-menu-links span").allTextContents(), ["命中", "命中", "命中", "命中"]);
  const first = page.locator(".ac-menus").last().locator("article").first();
  assert.deepEqual(await first.locator(".ac-menu-links img").evaluateAll(els=>els.map(el=>el.parentElement.href)), ["https://pbs.twimg.com/media/circle_a","https://pbs.twimg.com/media/second_circle_a"]);
  assert.deepEqual(await first.locator(".ac-menu-links small").allTextContents(), ["1 / 2","2 / 2"]);
  assert.equal(await page.locator(".ac-menus").last().getByText(/待核实/).count(), 0);
  assert.deepEqual(requests.slice(3).sort(), ["circle_a", "circle_b"]);
  assert.deepEqual(errors, []);
});
