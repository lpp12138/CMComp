import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BookOpen, MapPin, ShoppingBag, Star } from "lucide-react";
import { transformWithOxc } from "vite";

test("list favorites reflect pending sync independently of the optimistic star", async () => {
  const file = new URL("../src/Circles.jsx", import.meta.url);
  const source = await readFile(file, "utf8");
  // Render the actual VirtualDetails row without mounting the feed or browser storage.
  const row = source.match(
    /<VirtualDetails\b[\s\S]*?renderRow=\{([\s\S]*?<\/article>\s*\))\}/,
  )[1];
  const { code } = await transformWithOxc(
    "const renderRow = " + row,
    file.pathname,
    { jsx: { runtime: "classic" } },
  );
  const calls = [];
  const context = {
    React,
    BookOpen,
    MapPin,
    ShoppingBag,
    Star,
    Art: () => null,
    byBooth: new Map(),
    edge: null,
    swatches: {},
    star: (b) => calls.push(b),
  };
  const makeRow = new Function(
    ...Object.keys(context),
    "readOnly",
    code + "\nreturn renderRow;",
  );
  const render = makeRow(...Object.values(context), false);
  const booth = {
    id: "a",
    name: "Example",
    day: 1,
    hall: "西1",
    space: "a01a",
  };
  for (const marked of [true, false]) {
    for (const syncing of [true, false]) {
      const item = { ...booth, marked, syncing };
      const article = render(item);
      const html = renderToStaticMarkup(article);
      const button = html.match(
        /<button[^>]*aria-pressed[^>]*>.*?<\/button>/s,
      )[0];
      assert.ok(button.includes('aria-busy="' + syncing + '"'), button);
      assert.ok(button.includes('aria-pressed="' + marked + '"'));
      assert.ok(button.includes("Example"));
      assert.equal(button.includes("…"), syncing);
      assert.equal(button.includes("<svg"), !syncing);
      const click = (node) =>
        React.Children.forEach(node, (child) => {
          if (!React.isValidElement(child)) return;
          if ("aria-pressed" in child.props) child.props.onClick();
          else click(child.props.children);
        });
      click(article);
      assert.equal(calls.pop(), item);
    }
  }
  const readOnly = makeRow(...Object.values(context), true);
  assert.doesNotMatch(renderToStaticMarkup(readOnly(booth)), /aria-pressed/);
});
