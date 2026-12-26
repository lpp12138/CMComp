import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";

test("settings back restores the visible booth and offset across list remounts", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  const browser = await chromium?.launch().catch(() => null);
  if (!browser) return t.skip("Chromium unavailable");
  const dir = await mkdtemp(join(tmpdir(), "cmcomp-123-"));
  t.after(async () => {
    await browser.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { output } = await build({
    logLevel: "error",
    envFile: false,
    cacheDir: join(dir, "cache"),
    build: { write: false, outDir: join(dir, "dist") },
  });
  const assets = new Map(output.map((file) => ["/" + file.fileName, file]));
  const origin = "http://127.0.0.1:4317";
  const page = await browser.newPage({
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(12000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
    const file = assets.get(
      url.pathname === "/" ? "/index.html" : url.pathname,
    );
    if (!file) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: file.code || file.source,
      contentType: file.fileName.endsWith(".js")
        ? "text/javascript"
        : "text/" + file.fileName.split(".").pop(),
    });
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(origin + "/?event=C109");
  await page.locator(".cv-find input").waitFor();
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("cmcomp-personal", 1);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("workspace", "readwrite");
          const booths = Array.from({ length: 250 }, (_, i) => ({
            id: "id" + i,
            name: "fixture " + i,
            hall: "东1",
            day: 1,
            space: "ア" + ((i % 50) + 1) + "a",
            marked: i < 85,
          }));
          const items = booths.map(({ id }) => ({
            boothId: id,
            id: "order" + id,
            name: "order",
            quantity: 1,
            price: 100,
            requesterId: "me",
          }));
          tx.objectStore("workspace").put(
            { event: "C109", maps: {}, items, booths },
            "C109",
          );
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );
  const settle = () =>
    page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
        ),
    );
  for (const [open, width, selector, starred] of [
    ["shopping", 390, ".purchase-group"],
    ["menus", 390, ".rows .entry"],
    ["menus", 390, ".rows .entry", true],
    ["", 1280, "#map-list .entry"],
    ["", 390, "#map-list .entry"],
  ])
    await t.test(
      (open || "map") + " " + width + (starred ? " starred" : ""),
      async () => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(origin + "/?event=C109&open=" + open);
        const entries = page.locator(selector);
        await entries.first().waitFor();
        if (starred) {
          await page.locator('aside [aria-label="仅看星标"]').click();
          await entries.nth(84).waitFor();
        }
        await settle();
        await entries.first().evaluate((el) => {
          const list = el.closest(".rows") || el.parentElement;
          if (
            /auto|scroll/.test(getComputedStyle(list).overflowY) &&
            list.scrollHeight > list.clientHeight + 1
          )
            list.scrollTop = 13027;
          else
            window.scrollTo(
              0,
              Math.min(13027, Math.floor(list.scrollHeight / 2)),
            );
        });
        await settle();
        const position = () =>
          entries.evaluateAll((nodes) => {
            const list = nodes[0].closest(".rows") || nodes[0].parentElement;
            const top = Math.max(
              0,
              document.querySelector("header").getBoundingClientRect().bottom,
              list.getBoundingClientRect().top,
            );
            const first = nodes.find(
              (node) => node.getBoundingClientRect().bottom > top,
            );
            return {
              name: first?.textContent.match(/fixture \d+/)?.[0],
              offset: first?.getBoundingClientRect().top - top,
              height: first?.getBoundingClientRect().height,
            };
          });
        const before = await position();
        assert.ok(
          before.name && before.name !== "fixture 0",
          JSON.stringify(before),
        );
        if (width < 740) {
          await page.locator(".chat-open").click();
          await page
            .getByRole("button", { name: "模型设置", exact: true })
            .click();
        } else await page.locator(".agent-link").click();
        await page.locator(".settings-title button").first().waitFor();
        assert.equal(await page.evaluate(() => scrollY), 0);
        if (open) {
          await page.locator("#tab-display").click();
          await page
            .locator('select:has(option[value="compact"])')
            .selectOption(
              open === "shopping" || starred ? "compact" : "standard",
            );
        }
        await page.locator(".settings-title button").first().click();
        await entries.first().waitFor();
        await settle();
        const after = await position();
        assert.equal(
          after.name,
          before.name,
          JSON.stringify({ before, after }),
        );
        const target =
          -before.offset >= after.height
            ? (before.offset / before.height) * after.height
            : before.offset;
        assert.ok(
          Math.abs(after.offset - target) <= 1,
          JSON.stringify({ before, after }),
        );
      },
    );
  assert.deepEqual(errors, []);
});
