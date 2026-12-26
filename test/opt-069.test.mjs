import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import Papa from "papaparse";
import { transformWithOxc } from "vite";
import * as shopping from "../src/shopping.js";

// Exercise BatchItems' actual input, paste and OCR handlers with local hook slots.
const source = readFileSync(new URL("../src/BatchItems.jsx", import.meta.url), "utf8");
const { code } = await transformWithOxc(
  source.slice(source.indexOf("function blank")).replace("export default ", ""),
  "BatchItems.jsx", { jsx: { runtime: "classic" } },
);
function fixture() {
  let index, reply, nodes;
  const slots = [];
  function useState(initial) {
    const key = index++;
    if (!(key in slots)) slots[key] = initial;
    return [slots[key], (v) => {
      slots[key] = typeof v === "function" ? v(slots[key]) : v;
    }];
  }
  const env = {
    React: { ...React, useLayoutEffect() {} }, useState, Papa, ...shopping,
    useRef: (current) => useState({ current })[0],
    language: "zh", tr: String, yen: String, confirm: () => true,
    Plus: "i", Sparkles: "i", Trash2: "i",
    asImage: async () => ({ url: "local" }),
    chatCompletion: async () => ({ content: JSON.stringify(reply) }),
  };
  const draw = new Function(...Object.keys(env), code + "\nreturn BatchItems;")(...Object.values(env));
  function render(id = "a") {
    index = 0;
    nodes = [];
    function visit(element) {
      if (!React.isValidElement(element)) return;
      nodes.push(element.props);
      React.Children.forEach(element.props.children, visit);
    }
    visit(draw({ booth: { id, imageUrl: id }, options: { base: "local", model: "stub" } }));
  }
  render();
  const fields = (name) => nodes.filter((p) => p.name === name);
  const button = (text) => nodes.find((p) => p.onClick && React.Children.toArray(p.children).includes(text));
  return {
    render, button,
    values: (key) => fields(key).map((p) => p.value),
    edit(key, i, value) {
      fields(key)[i].onChange({ target: { value } });
      render();
    },
    paste(text) {
      fields("name")[0].onPaste({ clipboardData: { getData: () => text }, preventDefault() {} });
      render();
    },
    async scan(...prices) {
      reply = prices.map((price) => ({ name: "新刊", price }));
      await button("AI 识别品书商品").onClick();
      render();
    },
  };
}

test("069 edited OCR matches original and corrected prices without losing quantity or duplicates", async () => {
  const app = fixture();
  await app.scan(500);
  app.edit("price", 0, "600");
  app.edit("quantity", 0, "3");
  await app.scan(600);
  await app.scan(500);
  assert.deepEqual(app.values("quantity"), ["3"]);
  await app.scan(600, 600);
  assert.deepEqual(app.values("quantity"), ["3", "1"]);
  await app.scan(600, 500);
  assert.deepEqual(app.values("price"), ["600", "600"]);
  app.render("b");
  assert.deepEqual(app.values("name"), [""]);
});

test("116 undo removes only the latest pasted IDs, preserving manual and OCR rows", async () => {
  const app = fixture();
  app.edit("name", 0, "手写");
  app.paste("A\nB");
  app.paste("C\nD");
  app.edit("name", 1, "修改 C");
  await app.scan(500);
  assert.deepEqual(app.values("name"), ["手写", "修改 C", "D", "A", "B", "新刊"]);
  for (const expected of [["手写", "A", "B", "新刊"], ["手写", "新刊"]]) {
    const undo = app.button("撤回上次粘贴");
    assert.equal(undo?.type, "button");
    undo.onClick();
    app.render();
    assert.deepEqual(app.values("name"), expected);
  }
  assert.equal(app.button("撤回上次粘贴"), undefined);
});

test("069 one incoming line cannot consume two rows, and a corrected match may need reassignment", async () => {
  const app = fixture();
  await app.scan(500, 500);
  app.edit("price", 0, "600");
  await app.scan(500, 600);
  assert.deepEqual(app.values("price"), ["600", "500"]);
  await app.scan(500, 600, 500);
  assert.deepEqual(app.values("price"), ["600", "500", "500"]);
});

test("116 undo a paste into an empty form leaves a usable blank row", () => {
  const app = fixture();
  app.paste("A\nB");
  app.button("撤回上次粘贴").onClick();
  app.render();
  assert.deepEqual(app.values("name"), [""]);
  assert.deepEqual(app.values("price"), ["0"]);
});
