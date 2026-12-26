import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Star } from "lucide-react";
import { transformWithOxc } from "vite";
import { swatches } from "../src/circle.js";
import { markInk } from "../src/markColor.js";

const read = (file) =>
  readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
const source = read("main.jsx");
const palette = source.match(/<div className="palette">[\s\S]*?<\/div>/)[0];
const star = source.match(
  /<button\s+aria-label="仅看星标"[\s\S]*?<\/button>/,
)[0];
const { code } = await transformWithOxc(
  `function view(){ return <aside className="panel"><div className="tools">${star}</div>${palette}</aside> }`,
  "filters.jsx",
  { jsx: { runtime: "classic" } },
);
const render = new Function(
  "React",
  "Star",
  "stars",
  "swatches",
  "markInk",
  "todays",
  "color",
  code + "\nreturn view()",
);
const todays = swatches.map((_, color) => ({ color }));
function contrast(a, b) {
  function luminance(c) {
    const channels = c.startsWith("#")
      ? c
          .slice(1)
          .replace(/^(.)(.)(.)$/, "$1$1$2$2$3$3")
          .match(/../g)
          .map((v) => parseInt(v, 16))
      : c.match(/\d+/g).map(Number);
    return channels.reduce((sum, v, i) => {
      const x = v / 255;
      return (
        sum +
        [0.2126, 0.7152, 0.0722][i] *
          (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
      );
    }, 0.05);
  }
  const ratio = luminance(a) / luminance(b);
  return Math.max(ratio, 1 / ratio);
}

test("every favorite number has sufficient text contrast", () => {
  for (const hex of swatches.slice(1))
    assert.ok(contrast(hex, markInk(hex)) >= 4.5, hex);
});

test("selected favorite filters and star retain contrast in both themes", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const html = swatches
    .map((_, i) =>
      renderToStaticMarkup(
        render(React, Star, true, swatches, markInk, todays, i),
      ),
    )
    .join("");
  await page.setContent("<!doctype html>" + html);
  for (const file of ["style.css", "next.css", "field.css"])
    await page.addStyleTag({ content: read(file) });
  await page.addStyleTag({ content: "button { transition: none }" });
  for (const theme of ["light", "dark"]) {
    const { star, palette } = await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme;
      const button = document.querySelector(
        '.tools button[aria-pressed="true"]',
      );
      return {
        star: [
          getComputedStyle(button).backgroundColor,
          getComputedStyle(button.querySelector("svg")).stroke,
        ],
        palette: Array.from(
          document.querySelectorAll('.palette button[aria-pressed="true"]'),
          (el) => [
            getComputedStyle(el).backgroundColor,
            getComputedStyle(el).color,
          ],
        ),
      };
    }, theme);
    assert.ok(contrast(...star) >= 3, theme + " star " + star);
    assert.equal(palette.length, swatches.length);
    for (const pair of palette)
      assert.ok(contrast(...pair) >= 4.5, theme + " " + pair);
  }
});
