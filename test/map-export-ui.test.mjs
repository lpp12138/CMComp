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
  const exportButton = studio.getByText("导出", { exact: true });
  assert.ok(await exportButton.isDisabled());
  await studio.locator(".print-thumb").first().click();
  assert.ok(await exportButton.isDisabled());
  await studio.getByLabel("导出页", { exact: true }).selectOption("one");
  assert.ok(await exportButton.isEnabled());
  await studio.getByLabel("导出页", { exact: true }).selectOption("all");
  await studio.getByText("前往检查").click();
  await studio.getByLabel("表格样式").waitFor();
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
  const paper = studio.getByLabel("纸张大小");
  assert.equal(await paper.inputValue(), "A4");
  const rail = studio.locator(".print-rail");
  await rail.getByRole("button", { name: "添加页面", exact: true }).click();
  assert.equal(await rail.locator(".print-thumb").count(), 2);
  assert.equal(
    await studio.locator(".print-heading strong").innerText(),
    "2 / 2",
  );
  await paper.selectOption("Letter");
  const ratio = async (locator) => {
    const box = await locator.boundingBox();
    return Math.max(box.width, box.height) / Math.min(box.width, box.height);
  };
  assert.ok(
    Math.abs(
      (await ratio(studio.locator(".print-preview .print-paper"))) - 11 / 8.5,
    ) < 0.002,
  );
  const thumb = rail.locator('[aria-current="page"] .print-paper');
  await thumb.waitFor();
  assert.ok(Math.abs((await ratio(thumb)) - 11 / 8.5) < 0.003);
  const sized = await PDFDocument.load(await save("pdf"));
  assert.deepEqual(
    sized.getPages().map((p) => p.getSize()),
    Array(2).fill({ width: 792, height: 612 }),
  );
  await studio.getByLabel("删除页").click();
  assert.equal(await paper.inputValue(), "Letter");
  await paper.selectOption("A4");
  await page.getByLabel("导出范围").selectOption("e123");
  const locked = studio.locator(".print-surface[data-locked]");
  const card = studio.locator(".print-purchases button").first();
  await card.waitFor();
  await locked.scrollIntoViewIfNeeded();
  const areaBox = await locked.boundingBox();
  const original = await save("png");
  async function drag(x, y, dx, dy) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
  }
  await locked.scrollIntoViewIfNeeded();
  const box = await locked.boundingBox();
  await drag(box.x + box.width * 0.15, box.y + box.height * 0.25, 31, 24);
  await page.mouse.wheel(0, -90);
  await locked.press("ArrowRight");
  await locked.press("+");
  assert.equal(await studio.locator(".print-zoom").count(), 0);
  assert.ok(original.equals(await save("png")));
  await card.scrollIntoViewIfNeeded();
  const start = await card.boundingBox();
  await drag(
    start.x + start.width / 2,
    start.y + start.height / 2,
    -areaBox.width * 0.2,
    -areaBox.height * 0.12,
  );
  const reset = studio.getByRole("button", { name: "重置购买标注" });
  await reset.waitFor();
  assert.ok(
    Math.abs((await card.boundingBox()).x - start.x + areaBox.width * 0.2) < 1,
  );
  const moved = await save("png");
  assert.ok(!moved.equals(original));
  await studio.getByLabel("撤销").click();
  assert.ok(original.equals(await save("png")));
  await studio.getByLabel("重做").click();
  assert.ok(moved.equals(await save("png")));
  await reset.click();
  assert.ok(original.equals(await save("png")));
  await studio.getByLabel("导出范围").selectOption("custom");
  await studio.locator(".print-zoom").waitFor();
  await studio.locator(".print-surface").press("ArrowRight");
  assert.ok(!original.equals(await save("png")));
  await studio.getByLabel("导出范围").selectOption("e123");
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
  await studio.getByLabel("选择页面类型").selectOption("zoom");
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
        window.printCSS =
          frame.contentDocument.querySelector("style").textContent;
        window.printedPages = [...frame.contentDocument.images].map(
          (i) => i.className,
        );
      });
    });
    observer.observe(document.body, { childList: true });
  });
  await paper.selectOption("A5");
  await studio.getByRole("button", { name: "打印", exact: true }).click();
  await page.waitForFunction(() => window.printedPages);
  const printed = await page.evaluate(() => window.printedPages);
  assert.match(await page.evaluate(() => window.printCSS), /size:210mm 148mm/);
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
