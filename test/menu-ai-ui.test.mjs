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
      base: "https://api.deepseek.com/v1",
      model: "deepseek-v4-pro",
      key: "fixture",
    });
  });
  const requests = [];
  await page.route("**/api/agent/menus", (r) => {
    requests.push("search");
    assert.equal(r.request().postDataJSON().useWeb, true);
    return r.fulfill({
      json: ["a", "b"].map((side, i) => ({
        handle: "circle_" + side,
        menuUrl: "https://x.com/circle_" + side + "/status/12" + i,
        text: "C109 お品書き",
        images: ["https://pbs.twimg.com/media/fixture" + side + ".jpg"],
        verified: true,
      })),
    });
  });
  await page.route("**/api/agent/chat", (r) => {
    requests.push("judge");
    return r.fulfill({ json: { text: "[1]" } });
  });
  await page.route("https://pbs.twimg.com/**", (r) => r.abort());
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
              booths: ["a", "b"].map((side) => ({
                id: side,
                name: "Circle " + side,
                space: "ケ54" + side,
                hall: "东1",
                day: 1,
                marked: true,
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
  await fill.click();
  await dialog.getByText(/已更新 1/).waitFor();
  assert.deepEqual(requests, ["search", "judge"]);
  assert.deepEqual(errors, []);
});
