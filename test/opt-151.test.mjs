import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformWithOxc } from "vite";

test("header shows CMComp once and marks its adjacent logo as decorative", async () => {
  const source = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
  const brand = source.match(/<div className="brand">[\s\S]*?<\/div>/)[0];
  const { code } = await transformWithOxc(`const brand = (${brand});`, "brand.jsx", {
    jsx: { runtime: "classic" },
  });
  const render = new Function("React", "basePath", code + "\nreturn brand;");
  const html = renderToStaticMarkup(render(React, "/CMComp/"));
  const logo = html.match(/<img\b[^>]*>/)[0];
  assert.match(logo, / src="\/CMComp\/logo\.svg"/);
  assert.match(logo, / alt=""/);
  assert.match(html, />\s*CMComp\s*<\/div>/);
});
