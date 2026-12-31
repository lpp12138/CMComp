import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformWithOxc } from "vite";
import { formatUI } from "../scripts/ui-language.mjs";
import { languageNames, translateFor } from "../src/i18n.js";
import { boothMatcher } from "../src/layout.js";
import { progressLabels } from "../src/progress.js";

test("team search has a localized label even with a saved query", async () => {
  const file = new URL("../src/TeamDirectory.jsx", import.meta.url);
  const source = formatUI(await readFile(file, "utf8"), file.pathname).code;
  // Render the filters with an empty directory, isolating the browser-only menu reader.
  const { code } = await transformWithOxc(
    source.replace(/^import .*;$/gm, "").replace("export function", "function"),
    file.pathname,
    { jsx: { runtime: "classic" } },
  );
  const makeDirectory = new Function(
    "React", "progressLabels", "boothMatcher", "sessionStorage", "__ui", "tr", "FilterToggle",
    "const { useState } = React;\n" + code + "\nreturn TeamDirectory;",
  );
  const props = {
    team: { event: "demo", id: "test", me: { id: "me" }, members: [] },
    rows: [],
    entries: new Map(),
    day: 1,
  };
  const storage = {
    getItem: () => JSON.stringify({ member: "", phase: "", hall: "", query: "ABC" }),
  };
  for (const lang of Object.keys(languageNames)) {
    const tr = (text) => translateFor(text, lang);
    const Directory = makeDirectory(React, progressLabels, boothMatcher, storage, tr, tr, () => null);
    const markup = renderToStaticMarkup(React.createElement(Directory, props));
    const input = markup.match(/<input\b[^>]*type="search"[^>]*>/)?.[0];
    assert.match(input, /value="ABC"/);
    assert.ok(input.includes(`aria-label="${tr("搜索摊位或商品")}"`), input);
  }
});
