import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { preview } from "vite";

test("C109 desk links stay with the selected circle and open in map details", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  const outDir = "output/mobile";
  if (
    !chromium ||
    !existsSync(chromium.executablePath()) ||
    !existsSync(outDir + "/index.html")
  )
    return t.skip("Build the mobile client and install Chromium first");
  const server = await preview({
    mode: "mobile",
    build: { outDir },
    preview: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const origin = server.resolvedUrls.local[0];
  const page = await browser.newPage({
    locale: "en",
    viewport: { width: 320, height: 700 },
    hasTouch: true,
    isMobile: true,
  });
  page.setDefaultTimeout(6000);
  await page.route("**/*", (r) =>
    r.request().url().startsWith(origin) ? r.continue() : r.abort(),
  );
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "onLine", { value: false }),
  );
  await page.addInitScript(() => {
    window.androidBridge = {};
    window.socialCalls = [];
    window.Capacitor = {
      PluginHeaders: [
        {
          name: "CircleSession",
          methods: [{ name: "openSocial", rtype: "promise" }],
        },
      ],
      nativePromise: async (name, method, input) =>
        window.socialCalls.push([name, method, input.url]),
    };
  });
  await page.goto(origin);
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
                menuUrl: "https://example.org/menu/" + side,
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
  const search = async (code) => {
    // Focus opens search history and can rerender the controlled input.
    // Activate it separately so the new query survives the fullscreen change.
    const input = page.locator(".cv-find input");
    await input.tap();
    await input.fill(code);
    assert.equal(await input.inputValue(), code);
    await page.locator(".cv-find button").tap();
  };
  const links = async (parent, side) => {
    const urls = await parent
      .locator(".mr-links a")
      .evaluateAll((nodes) => nodes.map((n) => n.href));
    assert.deepEqual(urls, [
      "https://example.org/menu/" + side,
      "https://x.com/circle_" + side,
      "https://very-long-profile-host.example.org/" + side,
    ]);
  };
  await search("ケ54");
  const info = page.locator(".cv-info");
  for (const side of ["a", "b"]) {
    const group = info.getByRole("group", {
      name: "Circle " + side,
      exact: true,
    });
    await group.waitFor();
    await links(group, side);
    await group.getByRole("link", { name: "X", exact: true }).tap();
    await page.waitForFunction(
      (side) =>
        window.socialCalls.some(
          ([, method, url]) =>
            method === "openSocial" && url === "https://x.com/circle_" + side,
        ),
      side,
    );
    assert.equal(page.context().pages().length, 1);
  }
  assert.ok(await info.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  for (const side of ["b", "a"]) {
    if (side === "a") await page.locator(".cv-expand").tap();
    await search("ケ54" + side);
    await info
      .getByRole("group", { name: "Circle " + side, exact: true })
      .waitFor();
    await links(info, side);
    if (side === "b") {
      await info.locator(":scope > button[aria-label]").tap();
      const slot = await page
        .locator('.atlas-slot[data-side="b"]')
        .first()
        .boundingBox();
      await page.touchscreen.tap(
        slot.x + slot.width / 2,
        slot.y + slot.height / 2,
      );
    } else {
      await info.locator(".cv-circle button").first().tap();
    }
    const dialog = page.locator("dialog[open].booth-sheet");
    await dialog.waitFor();
    await links(dialog, side);
    await dialog.locator(".mr-links a").first().tap();
    await page.waitForFunction(
      (side) =>
        window.socialCalls.some(
          ([name, method, url]) =>
            name === "CircleSession" &&
            method === "openSocial" &&
            url === "https://example.org/menu/" + side,
        ),
      side,
    );
    assert.equal(page.context().pages().length, 1);
    await dialog.locator(".dialogtitle button").tap();
  }
});
