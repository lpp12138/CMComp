import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";

test("personal map exports the selected floor or view and remembers island detail", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const server = await createServer({
    mode: "pages",
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  t.after(() => server.close());
  const origin = server.resolvedUrls.local[0];
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 390, height: 840 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(8000);
  await page.route("**/*", (r) =>
    r.request().url().startsWith(origin) ? r.continue() : r.abort(),
  );
  await page.goto(origin + "?event=C109");
  await page.locator(".cv-find").waitFor();
  const launch = page.getByRole("button", { name: "导出", exact: true });
  await launch.click();
  const dialog = page.locator("dialog.export-sheet");
  const purchaseTab = dialog.getByRole("button", { name: "购买列表" });
  await purchaseTab.click();
  await dialog.getByText("当天暂无购买需求").waitFor();
  assert.ok(await dialog.getByText("保存 CSV").isDisabled());
  await page.getByLabel("关闭预览").click();
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("cmcomp-personal", 1);
        req.onsuccess = () => {
          const tx = req.result.transaction("workspace", "readwrite");
          tx.objectStore("workspace").put(
            {
              event: "C109",
              maps: {},
              booths: [
                {
                  id: "a",
                  day: 1,
                  hall: "东1",
                  space: "ケ54a",
                  name: "Circle A",
                  marked: true,
                },
              ],
              items: [
                {
                  id: "i",
                  boothId: "a",
                  quantity: 2,
                  price: 1200,
                  name: "新刊セット",
                  requesterId: "self",
                },
              ],
            },
            "C109",
          );
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
  const layers = page.getByRole("button", { name: "地图图层" });
  await layers.click();
  const detail = page.getByLabel("摊位显示");
  await detail.selectOption("1");
  await page.getByLabel("摊位号", { exact: true }).click();
  await page.reload();
  await layers.click();
  assert.equal(await detail.inputValue(), "1");
  await page.getByLabel("关闭图层").click();
  await page.locator(".cv-find input").fill("ケ54");
  await page.locator(".cv-find button").click();
  await page.locator(".cv-info").waitFor();
  await launch.click();
  await dialog.getByLabel("购买内容").check();
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  async function save(type) {
    const wait = page.waitForEvent("download");
    await dialog.getByText("保存 " + type, { exact: true }).click();
    return await wait;
  }
  for (const area of ["view", "floor", "e123"]) {
    await page.getByLabel("导出范围").selectOption(area);
    await page.getByLabel("图片长边").selectOption("2048");
    await dialog.locator("img").first().waitFor();
    const file = await save("PNG");
    assert.equal(file.suggestedFilename(), "C109-Day1-1F-" + area + ".png");
    const bytes = await readFile(await file.path());
    assert.equal(bytes.toString("ascii", 1, 4), "PNG");
    assert.equal(
      Math.max(bytes.readUInt32BE(16), bytes.readUInt32BE(20)),
      2048,
    );
    if (area === "view") {
      assert.equal(await dialog.getByRole("status").count(), 0);
      const pdf = await save("PDF");
      assert.equal(
        (await readFile(await pdf.path())).toString("ascii", 0, 5),
        "%PDF-",
      );
    }
  }
  await purchaseTab.click();
  await dialog.locator("img").first().waitFor();
  const csv = await save("CSV");
  assert.match(
    await readFile(await csv.path(), "utf8"),
    /ケ54a,Circle A,新刊セット/,
  );
  assert.equal(
    (await save("PDF")).suggestedFilename(),
    "C109-Day1-purchases.pdf",
  );
  await page.getByLabel("关闭预览").click();
  await layers.click();
  await page.getByText("恢复默认", { exact: true }).click();
  assert.equal(await detail.inputValue(), "all");
});
