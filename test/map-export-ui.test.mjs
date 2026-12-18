import { fillSearch } from "./search-input.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { unzipSync } from "fflate";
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
  const launch = page
    .locator(".bar nav")
    .getByRole("button", { name: "打印地图", exact: true });
  await launch.click();
  const studio = page.locator(".print-map");
  const purchaseTab = studio.getByRole("button", {
    name: "购买列表",
    exact: true,
  });
  await purchaseTab.click();
  await studio.getByText("当天暂无购买需求").waitFor();
  assert.ok(await studio.getByText("导出", { exact: true }).isDisabled());
  await page
    .locator(".bar nav")
    .getByRole("button", { name: "摊位地图", exact: true })
    .click();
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
                  color: 1,
                  note: "hidden note",
                  marked: true,
                },
                {
                  id: "b",
                  day: 1,
                  hall: "东1",
                  space: "ケ54b",
                  marked: true,
                  color: 5,
                  name: "Excluded B",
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
  await fillSearch(page.locator(".cv-find input"), "ケ54");
  await page.locator(".cv-find button").click();
  await page.locator(".cv-info").waitFor();

  await page
    .locator(".top .actions")
    .getByText("打印地图", { exact: true })
    .click();
  assert.equal(await detail.inputValue(), "1");
  await studio.getByLabel("购买内容").check();
  await studio.getByLabel("摊位号", { exact: true }).check();
  assert.ok(await studio.getByLabel("仅标记显示摊位号").isChecked());
  await studio.getByRole("button", { name: "收藏色 1", exact: true }).click();
  assert.match(
    await studio.locator(".print-marks > summary").innerText(),
    /1 ?\/ ?2/,
  );
  assert.ok(await studio.evaluate((el) => el.scrollWidth <= el.clientWidth));
  async function save(type) {
    await studio.getByLabel("导出格式").selectOption(type);
    const wait = page.waitForEvent("download");
    await studio.getByText("导出", { exact: true }).click();
    return readFile(await (await wait).path());
  }
  await page.getByLabel("导出范围").selectOption("e123");
  const aspect = studio.getByLabel("页面比例");
  await aspect.selectOption("wide");
  const landscape = await save("png");
  await aspect.selectOption("tall");
  await aspect.selectOption("wide");
  assert.ok(landscape.equals(await save("png")));
  await aspect.selectOption("auto");
  for (const area of ["floor1", "e123", "view"]) {
    await page.getByLabel("导出范围").selectOption(area);
    const bytes = await save("png");
    assert.equal(bytes.toString("ascii", 1, 4), "PNG");
    assert.equal(
      Math.max(bytes.readUInt32BE(16), bytes.readUInt32BE(20)),
      2048,
    );
  }
  const surface = studio.locator(".print-surface");
  const size = await surface.boundingBox();
  await surface.click({
    position: { x: size.width * 0.47, y: size.height * 0.5 },
  });
  const sheet = page.locator("dialog.booth-sheet");
  await sheet.getByRole("button", { name: "编辑", exact: true }).click();
  await page.locator('dialog input[name="name"]').fill("Circle A edited");
  await page.locator('dialog button.primary[type="submit"]').click();
  await page.locator("dialog[open]").waitFor({ state: "hidden" });
  await studio.getByLabel("复制页").click();
  await studio.getByLabel("日期", { exact: true }).selectOption("2");
  await studio.getByLabel("购买内容").uncheck();
  await studio.locator(".print-thumb").first().click();
  assert.equal(
    await studio.getByLabel("日期", { exact: true }).inputValue(),
    "1",
  );
  assert.ok(await studio.getByLabel("购买内容").isChecked());
  await studio.locator(".print-thumb").last().click();
  assert.equal(
    await studio.getByLabel("日期", { exact: true }).inputValue(),
    "2",
  );
  await studio.getByLabel("删除页").click();
  await studio.getByLabel("分页").selectOption("2x1");
  await studio.getByRole("button", { name: "添加放大页" }).click();
  await studio.getByLabel("导出范围").selectOption("e123");
  assert.equal((await PDFDocument.load(await save("pdf"))).getPageCount(), 3);
  assert.deepEqual(Object.keys(unzipSync(await save("png"))), [
    "001.png",
    "002.png",
    "003.png",
  ]);
  const html = (await save("html")).toString();
  assert.doesNotMatch(html, /Excluded B|hidden note/);
  const viewer = await browser.newPage();
  await viewer.context().setOffline(true);
  await viewer.setContent(html);
  assert.equal(await viewer.locator("#page option").count(), 3);
  await viewer.fill("#search", "新刊");
  await viewer.locator("#results button").first().click({ timeout: 3000 });
  assert.match(await viewer.locator("#info").innerText(), /Circle A edited/);
  await viewer.close();
  await purchaseTab.click();
  const csv = page.waitForEvent("download");
  await studio.getByText("导出筛选列表 CSV").click();
  assert.match(
    (await readFile(await (await csv).path())).toString(),
    /ケ54a,Circle A edited,新刊セット/,
  );
  await studio.getByLabel("表格样式").selectOption("image");
  await studio.getByLabel("复制页").click();
  await studio.getByLabel("表格样式").selectOption("text");
  await studio.getByRole("button", { name: "空白页", exact: true }).click();
  await studio.getByRole("button", { name: "文本框", exact: true }).click();
  await studio.getByLabel("文字内容").fill("集合地点");
  await studio.getByLabel("上移一页").click();
  assert.equal((await PDFDocument.load(await save("pdf"))).getPageCount(), 6);
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const frame = document.querySelector("iframe");
      if (!frame) return;
      observer.disconnect();
      frame.contentWindow.addEventListener("beforeprint", () => {
        window.printedPages = [...frame.contentDocument.images].map(
          (i) => i.className,
        );
      });
    });
    observer.observe(document.body, { childList: true });
  });
  await studio.getByRole("button", { name: "打印", exact: true }).click();
  await page.waitForFunction(() => window.printedPages);
  const printed = await page.evaluate(() => window.printedPages);
  assert.equal(printed.length, 6);
  assert.deepEqual(printed.slice(2, 5), ["tall", "wide", "tall"]);
  await studio.locator(".print-thumb").nth(2).click();
  assert.equal(await studio.getByLabel("表格样式").inputValue(), "image");
  await studio.getByLabel("导出页", { exact: true }).selectOption("one");
  assert.equal((await PDFDocument.load(await save("pdf"))).getPageCount(), 1);
  await page
    .locator(".bar nav")
    .getByRole("button", { name: "摊位地图", exact: true })
    .click();
  await layers.click();
  assert.equal(
    await page.getByLabel("摊位号", { exact: true }).isChecked(),
    false,
  );
  await page.getByText("恢复默认", { exact: true }).click();
  assert.equal(await detail.inputValue(), "all");
});
