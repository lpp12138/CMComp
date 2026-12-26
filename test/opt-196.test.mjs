import assert from "node:assert/strict";
import test from "node:test";
import { build } from "vite";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";

test("production loads only the selected locale and keeps synchronous export labels", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "cm196-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const { output } = await build({
    logLevel: "error",
    envFile: false,
    build: {
      write: false,
      rolldownOptions: {
        input: "language-fixture",
        output: { entryFileNames: "fixture.mjs", chunkFileNames: "[name].mjs" },
      },
    },
    plugins: [
      {
        name: "language-fixture",
        resolveId: (id) => (id === "language-fixture" ? id : null),
        load: (id) =>
          id === "language-fixture"
            ? 'import * as lang from "/src/i18n.js"; globalThis.fixture196 = lang;'
            : null,
      },
    ],
  });
  const chunks = output.filter((file) => file.type === "chunk");
  const locales = chunks.filter((file) => file.name.includes("translations-"));
  assert.equal(locales.length, 4);
  for (const file of chunks) {
    if (locales.includes(file) && !file.name.endsWith("translations-ja"))
      continue;
    await writeFile(join(folder, file.fileName), file.code);
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    delete globalThis.fixture196;
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
  const storage = { "cmcomp.lang": "zh-CN" };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: storage,
  });
  const { purchaseCsv } = await import("../src/purchaseExport.js");
  const { translateFor } = await import("../src/i18n.js");
  await import(pathToFileURL(join(folder, "fixture.mjs")));
  const ui = globalThis.fixture196;
  await ui.prepareLanguage();
  assert.equal(ui.syncLanguage().language, "zh-CN");
  for (const lang of ["en", "zh-TW", "ja", "ko"]) {
    assert.equal(
      ui.translateFor("跟随系统", lang),
      translateFor("跟随系统", lang),
    );
    assert.equal(
      await purchaseCsv([], (key) => ui.translateFor(key, lang)).text(),
      await purchaseCsv([], (key) => translateFor(key, lang)).text(),
    );
  }
  storage["cmcomp.lang"] = "ja";
  await ui.prepareLanguage();
  assert.equal(ui.syncLanguage().language, "ja");
  assert.equal(ui.tr(" 摊位地图 "), " マップ ");
  assert.equal(ui.tr("unknown"), "unknown");
  storage["cmcomp.lang"] = "ko"; // deliberately missing file
  const warn = t.mock.method(console, "warn", () => {});
  globalThis.window = new EventTarget();
  t.after(() => {
    delete globalThis.window;
  });
  await ui.prepareLanguage();
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[1].message, /translations-ko/);
  assert.equal(ui.syncLanguage().language, "zh-CN");
  assert.equal(ui.tr("摊位地图"), "摊位地图");
});
