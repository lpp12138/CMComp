import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { profile } from "../src/browserScan.js";
import { sharedAccounts, identity } from "../src/mcpScan.js";
import { menuFinding } from "../src/menuFinding.js";
import { transformWithOxc } from "vite";
import { menuPatch, samePost } from "../src/menuDecision.js";
import { menuScope } from "../src/menuSearch.js";

const source = readFileSync(
  new URL("../src/MenusScan.jsx", import.meta.url),
  "utf8",
);
const { code } = await transformWithOxc(
  source
    .slice(source.indexOf("function sharedPost"))
    .replace("export default ", ""),
  "MenusScan.jsx",
  { jsx: { runtime: "classic" } },
);

// Exercise both sets of click handlers with isolated hook slots and no DOM or network.
function fixture() {
  const states = [];
  let index;
  function useState(init) {
    const i = index++;
    if (!(i in states)) states[i] = typeof init === "function" ? init() : init;
    return [
      states[i],
      (value) => {
        states[i] = typeof value === "function" ? value(states[i]) : value;
      },
    ];
  }
  const noop = () => null;
  const bindings = {
    MenuScanTimeout: () => null,
    useMenuScanTimeout: () => ({seconds: 0}),
    React: {
      ...React,
      useLayoutEffect: (effect) => effect(),
      useMemo: (compute) => compute(),
    },
    sharedAccounts,
    identity,
    profile,
    menuFinding,
    useState,
    useRef: (current) => useState({ current })[0],
    useEffect: noop,
    menuScope,
    menuPatch,
    samePost,
    tr: (s) => s,
    Sparkles: noop,
    Settings2: noop,
    ExternalLink: noop,
    searchNames: {},
  };
  const Scan = new Function(
    ...Object.keys(bindings),
    code + "\nreturn MenusScan;",
  )(...Object.values(bindings));
  const booths = ["a", "b"].map((id) => ({ id, name: id }));
  const rows = booths.map(({ id }, i) => ({
    id,
    status: "ready",
    candidates: [
      {
        confident: true,
        menuUrl: "https://x.com/test/status/" + (123 + i),
        images: [id + "-cover", id + "-menu"],
      },
    ],
  }));
  const writes = [];
  function render() {
    index = 0;
    const nodes = [];
    function visit(node) {
      if (!React.isValidElement(node)) return;
      nodes.push(node);
      if (node.type.name === "Candidate") visit(node.type(node.props));
      else React.Children.forEach(node.props.children, visit);
    }
    visit(
      Scan({
        booths,
        provider: "reader",
        scan: async () => rows,
        apply: async (items) => writes.push(items),
      }),
    );
    return nodes;
  }
  const click = (label) =>
    render()
      .find(
        ({ type, props }) =>
          type === "button" &&
          [
            props.title,
            ...React.Children.toArray(props.children).flatMap((el) =>
              el.type === React.Fragment
                ? React.Children.toArray(el.props.children)
                : el,
            ),
          ].includes(label),
      )
      .props.onClick();
  return { render, click, writes };
}

test("changing the preview photo also changes the verified batch for only that booth", async () => {
  const { click, writes, render } = fixture();
  await click("仅预览");
  await click("选择配图 2");
  assert.equal(writes.length, 0);
  assert.deepEqual(
    render()
      .filter((n) => n.props.title?.startsWith("选择配图"))
      .map((n) => n.props["aria-pressed"]),
    [false, true, true, false],
  );
  await click("补齐已核实项");
  assert.deepEqual(
    writes[0].map((p) => p.imageUrl),
    ["a-menu", "b-cover"],
  );
});

test("multi-image previews explain the default and keep single saves in sync", async () => {
  const { render, click, writes } = fixture();
  await click("仅预览");
  assert.ok(
    render().some(
      (n) => n.props.children === "默认选中首图，可点击其他图片改选。",
    ),
  );
  await click("选择配图 2");
  await click("关联原帖");
  assert.equal(writes.length, 0);
  await click("确认修改");
  assert.deepEqual(
    writes[0].map((p) => p.imageUrl),
    ["a-menu"],
  );
});

test("automatic fill still chooses the first photo without preview", async () => {
  const { click, writes } = fixture();
  await click("寻找并补齐品书");
  assert.deepEqual(
    writes[0].map((p) => p.imageUrl),
    ["a-cover", "b-cover"],
  );
});

test("canceling another scan preserves the selected photo", async () => {
  const { click, writes, render } = fixture();
  await click("仅预览");
  await click("选择配图 2");
  const next = click("仅预览");
  assert.ok(
    render().find((n) => n.props.title === "选择配图 2").props.disabled,
  );
  await click("停止");
  await next;
  await click("补齐已核实项");
  assert.equal(writes[0][0].imageUrl, "a-menu");
});

test("deselecting a cover does not save that photo in a batch", async () => {
  const { click, writes } = fixture();
  await click("仅预览");
  await click("选择配图 1");
  await click("补齐已核实项");
  assert.deepEqual(writes[0][0], {
    id: "a",
    menuUrl: "https://x.com/test/status/123",
  });
});
