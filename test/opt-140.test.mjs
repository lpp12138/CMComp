import test from "node:test";
import { existsSync } from "node:fs";
import { createServer } from "vite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
test("clear map and menu filters without losing selected booth or date", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Chromium unavailable");
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp140-"));
  const server = await createServer({
    cacheDir,
    server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
    logLevel: "error",
  });
  let browser, page;
  try {
    await server.listen();
    const base = server.resolvedUrls.local[0];
    browser = await chromium.launch();
    page = await browser.newPage({
      locale: "zh-CN",
      serviceWorkers: "block",
      viewport: { width: 1440, height: 960 },
    });
    await page.route("**/*", (route) =>
      route.request().url().startsWith(base) ? route.continue() : route.abort(),
    );
    page.on("pageerror", (e) => console.error(e.message));
    page.setDefaultTimeout(25000);
    page.setDefaultNavigationTimeout(90000);
    await page.addInitScript(() => {
      localStorage["cmcomp.event"] = "C110";
    });
    await page.goto(base);
    await page.locator("#map-list .sectiontitle").waitFor();
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open("cmcomp-personal", 1);
          request.onsuccess = () => {
            const tx = request.result.transaction("workspace", "readwrite");
            tx.objectStore("workspace").put(
              {
                event: "C110",
                maps: {},
                items: [],
                booths: ["A", "B", "C", "D"].map((id, i) => ({
                  id,
                  name: "Circle " + id,
                  hall: i < 2 ? "东1" : "东2",
                  space: "A0" + (i + 1) + "a",
                  day: i === 3 ? 1 : 2,
                  marked: i === 0,
                  color: i === 0 ? 2 : 0,
                  note: i === 0 ? "memo" : "",
                  catalog: i === 2,
                })),
              },
              "C110",
            );
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(tx.error);
          };
          request.onerror = () => reject(request.error);
        }),
    );
    await page.reload();
    const day = page.getByRole("button", { name: /^Day 2/ }).first();
    await day.click();
    const panel = page.locator("aside.panel"),
      title = panel.locator(".sectiontitle"),
      clear = title.getByText("清除筛选"),
      search = panel.locator("input[type=search]");
    const selected = panel.locator(".entry.chosen");
    await panel.locator("button.row").filter({ hasText: "Circle A" }).click();
    await page.locator("dialog[open]").waitFor();
    await page.keyboard.press("Escape");
    await panel.locator(".filterbar select").selectOption("东1");
    await panel.getByText("有备注", { exact: true }).click();
    await panel.locator(".palette button").filter({ hasText: "2" }).click();
    await panel.locator(".tools button[aria-pressed]").click();
    await search.fill("Circle A");
    assert.equal(await selected.count(), 1);
    assert.equal(await title.locator("span").innerText(), "1 / 3");
    const toggle = panel.locator(".filter-toggle");
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal(await toggle.locator("span").innerText(), "3");
    assert.equal(await panel.locator(".filterbar").isVisible(), false);
    assert.equal(await panel.locator(".palette").isVisible(), false);
    assert.equal(await search.inputValue(), "Circle A");
    assert.equal(await title.locator("span").innerText(), "1 / 3");
    await toggle.press("Enter");
    assert.equal(await panel.locator(".filterbar select").inputValue(), "东1");
    await toggle.click();
    await clear.click();
    assert.equal(await toggle.locator("span").count(), 0);
    await toggle.click();
    assert.equal(await search.inputValue(), "");
    assert.equal(await panel.locator(".filterbar select").inputValue(), "");
    assert.equal(
      await panel
        .locator(".filterbar [aria-pressed=true], .tools [aria-pressed=true]")
        .count(),
      0,
    );
    assert.equal(
      await panel.locator(".palette [aria-pressed=true]").innerText(),
      "全",
    );
    assert.equal(await clear.count(), 0);
    assert.equal(await panel.locator(".entry").count(), 3);
    assert.match(await selected.innerText(), /Circle A/);
    await search.fill("no-match");
    assert.equal(await title.locator("span").innerText(), "0 / 3");
    await panel.getByText("清除筛选").click();
    assert.match(await selected.innerText(), /Circle A/);
    assert.equal(await day.getAttribute("aria-pressed"), "true");
    await page
      .getByRole("button", { name: "品书库", exact: true })
      .first()
      .click();
    await page.setViewportSize({ width: 340, height: 865 });
    await toggle.click();
    assert.ok(await panel.locator(".tools").evaluate((el) => el.scrollWidth <= el.clientWidth));
    await search.fill("Circle");
    assert.equal(await title.locator("span").innerText(), "2 / 2");
    assert.ok(
      await title.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    await clear.click();
    assert.equal(await title.locator("span").innerText(), "2");
  } finally {
    await browser?.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
