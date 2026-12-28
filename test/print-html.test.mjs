import assert from "node:assert/strict";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { existsSync } from "node:fs";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { printHtml } from "../src/printHtml.js";

const blob = new Blob(
  [
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
      "base64",
    ),
  ],
  { type: "image/png" },
);
const pages = [
  {
    title: "東1",
    blob,
    marks: [
      {
        x: 0.3,
        y: 0.5,
        title: "ケ54a",
        lines: ["同人誌 ×2"],
        internal: "excluded",
      },
    ],
  },
  {
    title: "東2",
    blob,
    marks: [
      {
        x: 0.7,
        y: 0.4,
        title: "ケ55b",
        lines: ["新刊 ×1", "</script><b>test</b>"],
      },
    ],
  },
];
test("HTML export embeds only printable fields, preserving CJK data as text", async () => {
  const file = await printHtml(pages, {
    event: "C109",
    day: 1,
    language: "ja",
  });
  assert.match(file.type, /text\/html/);
  const html = await file.text();
  assert.match(html, /スペース・品名を検索/);
  assert.equal(html.match(/data:image\/png;base64,/g).length, 2);
  assert.doesNotMatch(html, /excluded|<b>test/);
});

test("Korean offline maps localize controls and retain booth names", async () => {
  const file = await printHtml(pages, {
    event: "C109",
    day: 1,
    language: "ko",
  });
  const html = await file.text();
  assert.match(html, /부스 또는 상품 검색/);
  assert.match(html, /ケ54a/);
});

test("built viewer opens from file offline, with pan, zoom, booth lookup and page switching", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const dir = await mkdtemp(join(tmpdir(), "cmcomp-map-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // The stringified viewer must also remain self-contained after minification.
  const entry = resolve("src/printHtml.js");
  await build({
    configFile: false,
    logLevel: "error",
    build: {
      outDir: dir,
      minify: true,
      lib: { entry, formats: ["es"], fileName: () => "viewer.mjs" },
    },
  });
  const mod = await import(pathToFileURL(join(dir, "viewer.mjs")));
  const file = await mod.printHtml(pages, {
    event: "C109",
    day: 1,
    language: "en",
  });
  const path = join(dir, "map.html");
  await writeFile(path, await file.text());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    offline: true,
    viewport: { width: 390, height: 780 },
    hasTouch: true,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(4000);
  await page.goto(pathToFileURL(path).href);
  assert.deepEqual(errors, []);
  assert.equal(
    await page.getByRole("button", { name: "Zoom out" }).isDisabled(),
    true,
  );
  await page.getByRole("button", { name: "ケ54a" }).tap();
  assert.equal(await page.locator("#details").innerText(), "同人誌 ×2");
  await page.getByRole("button", { name: "Fit" }).click();
  const touch = await page.context().newCDPSession(page);
  const send = (type, xs) =>
    touch.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: xs.map((x, id) => ({ id, x, y: 380 })),
    });
  await send("touchStart", [145, 245]);
  await send("touchMove", [95, 295]);
  await send("touchEnd", []);
  assert.equal(await page.locator("#scale").innerText(), "200%");
  await page.getByRole("button", { name: "Fit" }).tap();
  await page.mouse.move(210, 450);
  await page.mouse.wheel(0, -200);
  await page.waitForFunction(
    () => document.getElementById("scale").textContent !== "100%",
  );
  const map = page.locator("#map");
  const before = await map.boundingBox();
  await page.mouse.down();
  await page.mouse.move(250, 470);
  await page.mouse.up();
  assert.ok((await map.boundingBox()).x > before.x + 30);
  await page.getByRole("button", { name: "Markers" }).click();
  assert.equal(await page.locator("#pins").isVisible(), false);
  await page.getByRole("searchbox").fill("新刊");
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: "ケ55b" }).waitFor();
  assert.equal(await page.locator("#page").inputValue(), "1");
  assert.match(await page.locator("#details").innerText(), /<b>test<\/b>/);
  await page.setViewportSize({ width: 780, height: 390 });
  await page.waitForFunction(() => document.querySelector("#map").width < 390);
  assert.equal(await page.locator("#scale").innerText(), "400%");
  await page.setViewportSize({ width: 320, height: 620 });
  await page.getByRole("button", { name: "Previous page" }).click();
  await page.getByRole("button", { name: "ケ54a" }).waitFor();
  const search = page.getByRole("searchbox");
  await search.fill("ケ");
  await search.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  assert.equal(await page.locator("#results").isVisible(), true);
  await search.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "ケ55b" }).waitFor();
  assert.equal(await page.locator("#page").inputValue(), "1");
  assert.equal(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
    true,
  );
  assert.deepEqual(errors, []);
});
