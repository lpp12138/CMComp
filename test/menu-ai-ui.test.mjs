import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.mjs";

test("mobile AI menu search previews verified posts and fills without repeating paid requests", async (t) => {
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
    viewport: { width: 340, height: 865 },
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(4500);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage["cmcomp.agent"] = JSON.stringify({
      base: sessionStorage.testX
        ? "https://api.x.ai/v1"
        : "https://api.deepseek.com/v1",
      model: sessionStorage.testX ? "grok-4.7-latest" : "deepseek-v4-pro",
      key: "fixture",
    });
  });
  const requests = [];
  await page.route("**/api/agent/menus", (r) => {
    requests.push("search");
    assert.equal(r.request().postDataJSON().useWeb, true);
    return r.fulfill({
      json: [
        {
          handle: "circle_b",
          menuUrl: "https://x.com/circle_b/status/99",
          text: "C108 お品書き",
          images: [],
          verified: true,
        },
        ...["a", "b"].map((side, i) => ({
          handle: "circle_" + side,
          menuUrl: "https://x.com/circle_" + side + "/status/12" + i,
          text: "C109 お品書き",
          images: ["https://pbs.twimg.com/media/fixture" + side + ".jpg"],
          verified: true,
        })),
      ],
    });
  });
  await page.route("**/api/agent/chat", (r) => {
    requests.push("judge");
    return r.fulfill({ json: { text: "[1]" } });
  });
  let downloads = 0;
  await page.route("https://pbs.twimg.com/**", (r) => {
    if (!r.request().url().includes("fixturea")) return r.abort();
    downloads++;
    if (downloads > 1) return r.abort();
    return r.fulfill({
      headers: { "access-control-allow-origin": "*" },
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    });
  });
  await page.goto(base);
  await page.locator(".cv-find").waitFor();
  const seed = (shared, alias = false) =>
    page.evaluate(
      ({ shared, alias }) =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open("cmcomp-personal", 1);
          request.onsuccess = () => {
            const tx = request.result.transaction("workspace", "readwrite");
            tx.objectStore("workspace").put(
              {
                event: "C109",
                items: [],
                maps: {},
                booths: ["a", "b"].map((side) => ({
                  id: side,
                  name: "Circle " + side,
                  space: "ケ54" + side,
                  hall: "东1",
                  day: (shared || alias) && side === "b" ? 2 : 1,
                  marked: true,
                  socialUrl:
                    shared && side === "b"
                      ? "https://twitter.com/CIRCLE_A"
                      : "https://x.com/circle_" + side,
                  socialUrls: [
                    "https://very-long-profile-host.example.org/" + side,
                  ],
                  menuUrl:
                    alias && side === "a" ? "https://x.com/i/status/120" : "",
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
      { shared, alias },
    );
  await seed(false);
  await page.reload();
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  await button("品书库").click();
  await button("从社交媒体寻找品书").click();
  const dialog = page.locator("dialog[open] .ms-scan");
  await dialog.getByText("deepseek-v4-pro").waitFor();
  await button("仅预览").click();
  const fill = dialog.getByRole("button", { name: /补齐已核实项/ });
  await fill.waitFor();
  assert.match(await dialog.locator("summary").first().innerText(), /可补齐/);
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
  );
  await dialog.getByRole("button", { name: /需核对/ }).click();
  await dialog.getByText("AI 未确认是本届品书").waitFor();
  assert.deepEqual(await dialog.locator(".ms-post p").allTextContents(), [
    "C109 お品書き",
    "C108 お品書き",
  ]);
  const firstCandidate = dialog.locator(".ms-post").first();
  // An aborted image clears the selection and invalidates prior confirmation.
  await firstCandidate.getByText(/配图加载失败/).waitFor();
  await firstCandidate.getByRole("button", { name: /关联原帖/ }).click();
  await firstCandidate.getByRole("button", { name: "确认修改" }).waitFor();
  assert.match(await firstCandidate.locator("strong").innerText(), /Circle b · D1 东1 ケ54b/);
  await fill.click();
  await dialog.getByText(/已更新 1/).waitFor();
  await dialog.getByText("品书已缓存到本机").waitFor();
  assert.equal(
    await dialog.getByRole("button", { name: /关联原帖/ }).count(),
    0,
  );
  assert.equal(
    await dialog.getByRole("button", { name: /需核对.*1/ }).count(),
    1,
  );
  await page.reload();
  await button("品书库").click();
  const cached = page.locator('img[src^="blob:"][alt*="Circle a"]').first();
  await cached.waitFor();
  await cached.evaluate((img) => img.decode());
  assert.equal(downloads, 1);
  assert.deepEqual(requests, ["search", "judge"]);
  // The remaining booth now has an explicit announcement with multiple
  // photos. A second model call or a confirmation click is unnecessary.
  await page.route("**/api/agent/menus", (r) =>
    r.fulfill({
      json: [
        {
          handle: "circle_b",
          menuUrl: "https://x.com/circle_b/status/121",
          verified: true,
          text: "C109 お品書き Circle b ケ-54ab",
          images: [
            "https://pbs.twimg.com/media/fixturea.jpg",
            "https://pbs.twimg.com/media/extra.jpg",
          ],
        },
      ],
    }),
  );
  await button("从社交媒体寻找品书").click();
  await button("寻找并补齐品书").click();
  await dialog.getByText("品书已缓存到本机").waitFor();
  await dialog.getByText(/已更新 1/).waitFor();
  assert.equal(
    await dialog.getByRole("button", { name: /需核对.*0/ }).count(),
    1,
  );
  assert.equal(
    await dialog.getByRole("button", { name: /关联原帖/ }).count(),
    0,
  );
  assert.deepEqual(requests, ["search", "judge"]);
  assert.equal(downloads, 1);
  assert.equal(await dialog.locator(".ms-post .preview-image").count(), 2);
  assert.equal(await dialog.locator(".ms-post .preview-image").last().locator("img").getAttribute("alt"), "Circle b 2");
  // Retry one empty result by name and booth without replacing either
  // saved image or losing the other row when returning to the batch.
  await page.evaluate(() => {
    sessionStorage.testX = "1";
  });
  const retryCalls = [];
  await page.route("**/api/agent/menus", (r) => {
    const body = r.request().postDataJSON();
    retryCalls.push(body);
    return r.fulfill({
      json: body.circle
        ? [
            {
              handle: "new_account",
              menuUrl: "https://x.com/new_account/status/901",
              text: "C109 お品書き Circle a ケ54a",
              images: [],
              verified: false,
            },
          ]
        : [],
    });
  });
  await page.reload();
  await button("品书库").click();
  await button("从社交媒体寻找品书").click();
  await button("仅预览").click();
  await dialog
    .locator("p")
    .filter({ hasText: "Circle a" })
    .getByRole("button", { name: "单独核对社团和摊位" })
    .click();
  await dialog.getByText("C109 お品書き Circle a ケ54a").waitFor();
  assert.equal(retryCalls.length, 2);
  assert.equal(retryCalls[1].circle, "Circle a");
  assert.equal(retryCalls[1].space, "ケ54a");
  assert.equal(retryCalls[1].handles, undefined);
  assert.equal(
    await dialog.getByRole("button", { name: /补齐已核实项/ }).count(),
    0,
  );
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
  );
  await dialog.getByRole("button", { name: /其他摊位/ }).click();
  await dialog.locator("p").filter({ hasText: "Circle b" }).waitFor();
  await button("仅预览").click();
  await dialog.getByText("C109 お品書き Circle a ケ54a").waitFor();
  assert.equal(retryCalls.length, 2);
  await page.route("**/api/agent/menus", (r) => {
    assert.equal(r.request().postDataJSON().target.name, "Circle b");
    return r.fulfill({
      json: { accounts: ["https://x.com/circle_b"], posts: [] },
    });
  });
  await button("Agent 自主查找").click();
  assert.equal(await button("仅预览").isDisabled(), true);
  await dialog.getByLabel("查找范围").selectOption("b");
  await button("仅预览").click();
  await dialog.getByText(/候选账号.*circle_b/).waitFor();
  assert.equal(
    await dialog.getByRole("button", { name: "寻找并补齐品书" }).count(),
    0,
  );
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
  );
  // Enable the Mac-only entry on the next render. This fixture never opens X.
  await page.evaluate(() => {
    window.cmcompNativeLinks = true;
    window.cmcompMacBridgeVersion = 2;
    window.webkit = {
      messageHandlers: {
        cmcompSession: {
          async postMessage({ slot, input }) {
            if (
              slot !== "profile" ||
              !input.timeline ||
              input.handle !== "circle_b"
            )
              throw Error("unexpected profile");
            return {
              feed: [
                {
                  menuUrl: "https://x.com/circle_b/status/12345",
                  text: "C109",
                  images: ["https://pbs.twimg.com/media/fixtureb"],
                },
              ],
            };
          },
        },
      },
    };
  });
  await button("按社团名").click();
  await button("Agent 工具查找").click();
  const calls = [];
  await page.route("https://pbs.twimg.com/media/fixtureb?*", (r) =>
    r.fulfill({
      headers: { "access-control-allow-origin": "*" },
      contentType: "image/jpeg",
      body: "test",
    }),
  );
  await page.route("**/api/agent/chat", (r) => {
    const { messages } = r.request().postDataJSON();
    if (messages.length === 1) {
      calls.push("vision");
      return r.fulfill({ json: { text: "MENU | C109 | fixture" } });
    }
    const name =
      calls.length === 0
        ? "read_x_timeline"
        : calls.length === 1
          ? "inspect_image"
          : null;
    if (!name)
      return r.fulfill({
        json: {
          message: { role: "assistant" },
          text: JSON.stringify({
            matches: ["img1"],
            review: [],
            reason: "fixture verified",
          }),
        },
      });
    calls.push(name);
    return r.fulfill({
      json: {
        message: {
          role: "assistant",
          tool_calls: [
            {
              type: "function",
              id: name,
              function: {
                name,
                arguments: JSON.stringify(
                  name === "read_x_timeline"
                    ? { handle: "circle_b" }
                    : { id: "img1" },
                ),
              },
            },
          ],
        },
      },
    });
  });
  await dialog.getByLabel("查找范围").selectOption("b");
  await button("仅预览").click();
  await dialog.getByText(/fixture verified/).waitFor();
  assert.equal(await dialog.getByRole("button", { name: /命中.*1/ }).getAttribute("aria-pressed"), "true");
  assert.equal(await dialog.getByRole("button", { name: /需核对.*0/ }).isDisabled(), true);
  assert.doesNotMatch(await dialog.locator(".ms-post").innerText(), /请核对账号和摊位/);
  assert.deepEqual(calls, ["read_x_timeline", "inspect_image", "vision"]);
  assert.equal(
    await dialog.getByRole("button", { name: "寻找并补齐品书" }).count(),
    0,
  );
  assert.equal(
    await dialog
      .locator('a[href="https://x.com/circle_b/status/12345"]')
      .count(),
    1,
  );
  const savedImages = () =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open("cmcomp-personal", 1);
          request.onsuccess = () => {
            const tx = request.result.transaction("workspace");
            const read = tx.objectStore("workspace").get("C109");
            tx.oncomplete = () => resolve(read.result.booths.map((b) => b.imageUrl));
            tx.onabort = () => reject(tx.error);
          };
          request.onerror = () => reject(request.error);
        }),
    );
  // Only day one is visible, but day two owns the same account.
  await page.evaluate(() => delete sessionStorage.testX);
  await seed(true);
  await page.route("**/api/agent/chat", (r) =>
    r.fulfill({ json: { text: "[1]" } }),
  );
  await page.route("**/api/agent/menus", (r) =>
    r.fulfill({
      json: [
        {
          handle: "circle_a",
          menuUrl: "https://x.com/circle_a/status/120",
          text: "C109 お品書き",
          images: ["https://pbs.twimg.com/media/fixturea.jpg"],
          verified: true,
        },
      ],
    }),
  );
  await page.reload();
  await button("品书库").click();
  await button("从社交媒体寻找品书").click();
  assert.match(
    await dialog.locator(".ms-scope strong").innerText(),
    /1 个摊位/,
  );
  await button("寻找并补齐品书").click();
  await dialog.getByText(/已更新|没有可自动补齐/).waitFor();
  assert.doesNotMatch(await dialog.innerText(), /已更新/);
  assert.deepEqual(await savedImages(), ["", ""]);
  await dialog.getByRole("button", { name: /需核对.*1/ }).click();
  await dialog.getByText("同一账号关联多个摊位").waitFor();
  await dialog.getByRole("button", { name: /关联原帖/ }).click();
  await dialog.getByRole("button", { name: "确认修改" }).click();
  await dialog.getByText(/已更新 1/).waitFor();
  assert.deepEqual(await savedImages(), ["https://pbs.twimg.com/media/fixturea.jpg", ""]);
  // Another client adds a second owner after preview. The stored URL
  // has no handle, so the write check must use the original candidate.
  await seed(false, true);
  await page.reload();
  await button("品书库").click();
  await button("从社交媒体寻找品书").click();
  await button("仅预览").click();
  await fill.waitFor();
  await seed(true, true);
  await fill.click();
  await dialog.getByText("未发生更改").waitFor();
  await dialog.getByText("同一账号关联多个摊位").waitFor();
  assert.equal(await fill.count(), 0);
  assert.deepEqual(await savedImages(), ["", ""]);
  assert.deepEqual(errors, []);
});
