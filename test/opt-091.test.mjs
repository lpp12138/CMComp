import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";

test("switching one tab keeps pack, automatic and legacy cache clearing event-local", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Chromium unavailable");

  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-091-"));
  t.after(() => rm(cacheDir, { recursive: true, force: true }));
  const result = await build({
    configFile: false,
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    cacheDir,
    logLevel: "error",
    publicDir: false,
    build: {
      write: false,
      lib: {
        entry: join(process.cwd(), "test/fixture091.js"),
        formats: ["es"],
        fileName: "fixture",
      },
    },
    plugins: [
      {
        name: "event-cache-fixture",
        resolveId(id) {
          if (id === join(process.cwd(), "test/fixture091.js")) return id;
        },
        load(id) {
          if (id === join(process.cwd(), "test/fixture091.js"))
            return `
          import React from "react";
          import {createRoot} from "react-dom/client";
          import * as events from "/src/events.js";
          import * as menu from "/src/menuCache.js";
          import * as pack from "/src/offline.js";
          import {CacheSettings} from "/src/CacheSettings.jsx";
          Object.assign(window, {events, menu, pack,
            renderSettings: () => createRoot(document.body).render(
              React.createElement(CacheSettings, {policy: menu.menuCachePolicy()}))
          });
        `;
        },
      },
    ],
  });
  const script = (result[0] ?? result).output.find((file) => file.isEntry).code;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext();
  const origin = "https://cmcomp.test";
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/fixture.js")
      return route.fulfill({ contentType: "text/javascript", body: script });
    if (url.pathname === "/menu.png")
      return route.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
          "base64",
        ),
      });
    return route.fulfill({
      contentType: "text/html",
      body: '<body><script type="module" src="/fixture.js"></script>',
    });
  });

  const first = await context.newPage();
  const second = await context.newPage();
  await first.goto(origin);
  await second.goto(origin);
  await Promise.all([
    second.waitForURL("**/?event=C110"),
    second.evaluate(() => window.events.switchEvent("C110")),
  ]);

  async function populate(page, days) {
    assert.ok(
      await page.evaluate(async (days) => {
        const { events, menu, pack } = window;
        const id = events.activeEvent();
        await menu.saveMenuCachePolicy({ days });
        await pack.savePack(
          "same-owner",
          new Map([["same-key", new Blob([id])]]),
        );
        const cache = await caches.open(pack.tripImageCache);
        await cache.put("/legacy", new Response(id));
        return menu.cacheMenuImage(location.origin + "/menu.png");
      }, days),
    );
  }
  const read = (page) =>
    page.evaluate(async () => {
      const { events, menu, pack } = window;
      return [
        events.activeEvent(),
        menu.menuCachePolicy().days,
        (await menu.menuCacheStats()).count,
        (await (await pack.packedImage("same-key"))?.text()) ?? null,
        (await (await pack.readTripImage("/legacy"))?.text()) ?? null,
      ];
    });
  await populate(first, 7);
  await populate(second, 30);
  const retained = ["C110", 30, 1, "C110", "C110"];
  assert.deepEqual(await read(first), ["C109", 7, 1, "C109", "C109"]);
  assert.deepEqual(await read(second), retained);

  await first.evaluate(() => window.renderSettings());
  await first.locator(".thinking-choice small").nth(1).waitFor();
  await first.getByRole("button").click();
  await first.getByRole("status").filter({ hasText: /.+/ }).waitFor();
  assert.deepEqual(await read(first), ["C109", 7, 0, "C109", null]);
  await first.evaluate(() => window.pack.clearPacks());
  assert.deepEqual(await read(first), ["C109", 7, 0, null, null]);
  assert.deepEqual(await read(second), retained);
  await second.reload();
  assert.deepEqual(await read(second), retained);
});
