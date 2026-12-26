import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { build } from "vite";
import { swatches } from "../src/circle.js";
import { markInk } from "../src/markColor.js";

test("favorite editor keeps every swatch and outlines the selection in dark mode", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  // Render the editor without starting the app or accessing account data.
  const main = readFileSync(
    new URL("../src/main.jsx", import.meta.url),
    "utf8",
  );
  const editor = main.match(/function CircleEdit\([\s\S]*?\n\}/)?.[0];
  assert.ok(editor);
  const fixture = `
    import React, {useState} from "react";
    import {createRoot} from "react-dom/client";
    import {swatches} from "/src/circle.js";
    import {markInk} from "/src/markColor.js";
    import "/src/style.css";
    import "/src/next.css";
    import "/src/field.css";
    const linked = () => false;
    ${editor}
    createRoot(document.querySelector("dialog")).render(
      <CircleEdit b={{name:"Test", color:3}} onEdit={() => {}} />
    );
  `;
  const id = "favorite-editor-121.jsx";
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: id } },
    plugins: [
      {
        name: "favorite-editor-121",
        resolveId: (name) => (name === id ? id : null),
        load: (name) => (name === id ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(
    '<!doctype html><html data-theme="dark"><dialog open></dialog></html>',
  );
  await page.addStyleTag({
    content: output.find((f) => f.fileName.endsWith(".css")).source,
  });
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  const buttons = page.locator(".circle-colors button");
  await buttons.first().waitFor({ timeout: 20000 });
  const rgb = (hex) =>
    hex === "#fff"
      ? "rgb(255, 255, 255)"
      : "rgb(" +
        hex
          .slice(1)
          .match(/../g)
          .map((v) => parseInt(v, 16))
          .join(", ") +
        ")";
  for (const selected of [3, 16, 1]) {
    if (selected !== 3) await buttons.nth(selected - 1).click();
    const styles = await buttons.evaluateAll((nodes) =>
      nodes.map((node) => {
        const style = getComputedStyle(node);
        return [
          style.backgroundColor,
          style.color,
          node.ariaPressed,
          [style.outlineColor, style.outlineStyle, style.outlineWidth],
        ];
      }),
    );
    assert.equal(styles.length, swatches.length - 1);
    styles.forEach(([background, ink, pressed, outline], i) => {
      const hex = swatches[i + 1];
      assert.equal(background, rgb(hex));
      assert.equal(ink, rgb(markInk(hex)));
      assert.equal(pressed, String(i + 1 === selected));
      if (i + 1 === selected)
        assert.deepEqual(outline, ["rgb(235, 237, 255)", "solid", "2px"]);
    });
    assert.equal(
      await page.locator('[name="color"]').inputValue(),
      String(selected),
    );
  }
});
