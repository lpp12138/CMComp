import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { createServer } from "vite";

// Only the system picker and native file writer are substituted. Drive the
// actual editor, encoders and Capacitor plugin proxy for both platforms.
test("print editor saves and shares generated files through the native bridge", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const cacheDir = await mkdtemp(join(tmpdir(), "cm-native-export-"));
  const server = await createServer({
    mode: "pages",
    cacheDir,
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  t.after(async () => {
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  });
  const origin = server.resolvedUrls.local[0];
  const browser = await chromium.launch();
  t.after(() => browser.close());

  for (const platform of ["ios", "android"]) {
    const page = await browser.newPage({
      locale: "zh-CN",
      viewport: { width: 360, height: 800 },
      hasTouch: true,
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(15000);
    await page.route("**/*", (r) =>
      r.request().url().startsWith(origin) ? r.continue() : r.abort(),
    );
    const downloads = [];
    page.on("download", (d) => downloads.push(d.suggestedFilename()));
    let active,
      outcome,
      failWrite = false,
      serial = 0,
      multiChunk = false;
    const results = [];
    await page.exposeFunction("nativeCall", (plugin, method, data) => {
      assert.equal(plugin, "CMCompFiles");
      if (method === "beginExport") {
        assert.equal(active, undefined);
        active = { ...data, id: String(++serial), offset: 0, chunks: [] };
        return { id: active.id };
      }
      assert.equal(data.id, active.id);
      if (method === "discardExport") {
        active = undefined;
        return;
      }
      if (method === "appendExport") {
        if (failWrite) throw Error("No space left");
        assert.equal(data.offset, active.offset);
        const bytes = Buffer.from(data.base64, "base64");
        assert.ok(bytes.length > 0 && bytes.length <= 256 * 1024);
        active.chunks.push(bytes);
        active.offset += bytes.length;
        return;
      }
      assert.equal(method, "finishExport");
      assert.equal(active.offset, active.size);
      multiChunk ||= active.chunks.length > 1;
      results.push({
        name: active.name,
        type: active.mimeType,
        action: data.action,
        bytes: Buffer.concat(active.chunks),
      });
      active = undefined;
      return { status: outcome };
    });
    await page.addInitScript((platform) => {
      if (platform === "ios")
        window.webkit = { messageHandlers: { bridge: {} } };
      else window.androidBridge = {};
      window.Capacitor = {
        PluginHeaders: [
          {
            name: "CMCompFiles",
            methods: [
              "beginExport",
              "appendExport",
              "finishExport",
              "discardExport",
            ].map((name) => ({ name, rtype: "promise" })),
          },
        ],
        nativePromise: (...args) => window.nativeCall(...args),
      };
    }, platform);
    await page.goto(origin + "?event=C109");
    await page.locator(".cv-find").waitFor();
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open("cmcomp-personal", 1);
          req.onerror = () => reject(req.error);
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
                    name: "Sample",
                    marked: true,
                    sourceId: "1",
                    rawRow: ["Circle", "1", "1", "Sample"],
                  },
                ],
                items: [
                  {
                    id: "i",
                    boothId: "a",
                    name: "新刊セット",
                    price: 1200,
                    quantity: 2,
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
    await page
      .locator(".bar nav")
      .getByRole("button", { name: "打印地图", exact: true })
      .click();
    const studio = page.locator(".print-map");
    await studio.getByRole("button", { name: "购买列表", exact: true }).click();
    const dialog = page.locator("dialog.native-output[open]");
    async function transfer(action, status, feedback) {
      outcome = status;
      const name = action === "save" ? "保存文件" : "分享文件";
      const count = results.length;
      await dialog.getByRole("button", { name, exact: true }).click();
      await dialog.getByText(feedback).waitFor();
      assert.equal(results.length, count + 1);
      assert.equal(results.at(-1).action, action);
      return results.at(-1);
    }
    const share = () =>
      platform === "ios"
        ? transfer("share", "shared", "已完成分享")
        : transfer("share", "presented", "已打开分享面板");
    for (const [ext, type] of Object.entries({
      pdf: "application/pdf",
      png: "image/png",
      zip: "application/zip",
      html: "text/html",
      csv: "text/csv",
    })) {
      if (ext === "csv") {
        await studio.getByText("导出筛选列表 CSV").click();
      } else {
        await studio
          .getByLabel("导出页", { exact: true })
          .selectOption(ext === "png" ? "one" : "all");
        await studio
          .getByLabel("导出格式")
          .selectOption(ext === "zip" ? "png" : ext);
        await studio.locator(".print-save .primary").click();
      }
      await dialog.getByText("文件已生成").waitFor();
      assert.equal(active, undefined);
      assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth));
      if (ext === "png") {
        failWrite = true;
        const before = serial;
        await dialog.getByRole("button", { name: "保存文件" }).click();
        await dialog.getByText("保存失败，请重试。").waitFor();
        assert.equal(serial, before + 1);
        assert.equal(active, undefined);
        failWrite = false;
      }
      const cancelled =
        ext === "pdf" && (await transfer("save", "cancelled", "已取消保存"));
      const file = await transfer("save", "saved", "已保存文件");
      assert.ok(file.name.endsWith("." + ext));
      assert.equal(file.type, type);
      if (cancelled) assert.deepEqual(cancelled, file);
      if (platform === "ios" && ext === "csv")
        await transfer("share", "cancelled", "已取消分享");
      assert.deepEqual(await share(), { ...file, action: "share" });
      const { bytes } = file;
      if (ext === "pdf")
        assert.equal((await PDFDocument.load(bytes)).getPageCount(), 2);
      if (ext === "png")
        assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      if (ext === "zip")
        assert.deepEqual(Object.keys(unzipSync(bytes)), ["001.png", "002.png"]);
      if (ext === "html")
        assert.match(
          bytes.toString(),
          /^<!doctype html>.*data:image\/png;base64,/s,
        );
      if (ext === "csv")
        assert.match(bytes.toString(), /^\uFEFF日期.*ケ54a,Sample,新刊セット/s);
      await dialog.getByRole("button", { name: "关闭", exact: true }).click();
    }
    await page
      .locator(".bar")
      .getByRole("button", { name: "Circle.ms", exact: true })
      .click();
    const favorites = page
      .locator("dialog[open]")
      .getByRole("button", { name: "导出收藏 CSV" });
    await favorites.click();
    await dialog.getByText("文件已生成").waitFor();
    const csv = await transfer("save", "saved", "已保存文件");
    assert.equal(csv.name, "WebCatalog109-CMComp.csv");
    assert.equal(csv.type, "text/csv");
    assert.match(
      csv.bytes.toString(),
      /^Header,ComicMarketCD-ROMCatalog,ComicMarket109,.*\r\nCircle,1,1,Sample/,
    );
    assert.deepEqual(await share(), { ...csv, action: "share" });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.ok(await favorites.isVisible(), "Escape closed the parent dialog");
    assert.ok(multiChunk);
    assert.deepEqual(downloads, []);
    await page.close();
  }
});
