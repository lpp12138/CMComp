import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("switching forms in an open dialog keeps keyboard focus inside the new view", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const { output } = await build({
    logLevel: "error",
    envFile: false,
    build: { write: false },
  });
  const assets = new Map(output.map((file) => ["/" + file.fileName, file]));
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const origin = "http://127.0.0.1:4317";
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(15000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
    const asset = assets.get(
      url.pathname === "/" ? "/index.html" : url.pathname,
    );
    if (!asset) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: asset.code || asset.source,
      contentType: asset.fileName.endsWith(".js")
        ? "text/javascript"
        : "text/" + asset.fileName.split(".").pop(),
    });
  });
  await page.goto(origin + "/?join=MOCK144");
  const dialog = page.locator("dialog[open]");
  async function checkFocus(title) {
    await dialog.getByRole("heading", { name: title, exact: true }).waitFor();
    await dialog
      .locator("h2:focus, form :is(input,textarea,select):focus")
      .waitFor();
    assert.equal(await page.locator("dialog[open]").count(), 1);
  }
  for (const title of ["创建队伍", "加入队伍"]) {
    const toggle = dialog.getByRole("button", {
      name: new RegExp(title + "$"),
    });
    await toggle.focus();
    await page.keyboard.press("Enter");
    await checkFocus(title);
    await page.keyboard.press("Tab");
    assert.ok(await dialog.locator(":focus").count());
  }
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("cmcomp-personal", 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("workspace", "readwrite");
          tx.objectStore("workspace").put(
            {
              event: "C109",
              maps: {},
              items: [],
              booths: [
                {
                  id: "mock144",
                  name: "Focus fixture",
                  day: 1,
                  hall: "东",
                  space: "ケ54a",
                  color: 0,
                  marked: true,
                },
              ],
            },
            "C109",
          );
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
  );
  await page.goto(origin);
  await page
    .locator(".entry .row")
    .filter({ hasText: "Focus fixture" })
    .click();
  for (const [action, itemName] of [
    ["[data-add-item]", "New order"],
    ["[data-edit-item]", "Updated order"],
  ]) {
    await dialog.locator(action).first().press("Enter");
    const name = dialog.locator('input[name="name"]:focus');
    await name.waitFor();
    await name.fill(itemName);
    await dialog.locator("button.primary[type=submit]").click();
    await dialog.locator(action + ":focus").waitFor();
    await dialog.getByText(itemName, { exact: true }).first().waitFor();
  }
  await dialog
    .getByRole("button", { name: "编辑", exact: true })
    .press("Enter");
  await checkFocus("编辑摊位");
  const field = dialog.locator('input[name="name"]');
  await field.fill("Keyboard edit");
  assert.equal(
    await field.evaluate((input) => input === document.activeElement),
    true,
  );
});
