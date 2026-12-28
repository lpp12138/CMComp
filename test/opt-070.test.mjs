import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { profile } from "../src/browserScan.js";
import { sharedAccounts, identity } from "../src/mcpScan.js";
import { menuFinding } from "../src/menuFinding.js";
import { transformWithOxc } from "vite";
import { menuScope } from "../src/menuSearch.js";
import { menuPatch, samePost } from "../src/menuDecision.js";

// Exercise the real scan handlers with persistent hook slots and deferred scans.
const source = readFileSync(new URL("../src/MenusScan.jsx", import.meta.url), "utf8");
const { code } = await transformWithOxc(
  source.slice(source.indexOf("function sharedPost")).replace("export default ", ""),
  "MenusScan.jsx", { jsx: { runtime: "classic" } },
);
function setup() {
  let slot, request;
  const slots = [], writes = [];
  function useState(initial) {
    const key = slot++;
    if (!(key in slots)) slots[key] = typeof initial === "function" ? initial() : initial;
    return [slots[key], value => {
      slots[key] = typeof value === "function" ? value(slots[key]) : value;
    }];
  }
  const deps = {
    MenuScanTimeout: () => null,
    useMenuScanTimeout: () => ({seconds: 0}),
    React: { ...React, useLayoutEffect: effect => effect(), useMemo: compute => compute() },
    sharedAccounts, identity, profile, menuFinding, menuScope, menuPatch, samePost, useState, useEffect() {},
    useRef: current => useState({ current })[0], tr: x => x,
    Sparkles: "i", Settings2: "i", searchNames: {},
  };
  const render = new Function(...Object.keys(deps), code + "\nreturn MenusScan;")(...Object.values(deps));
  const props = {
    provider: "reader", booths: [{ id: 1 }, { id: 2 }],
    scan: () => (request = Promise.withResolvers()).promise,
    apply: batch => writes.push(batch),
  };
  function find(label) {
    slot = 0;
    function visit(el) {
      if (!React.isValidElement(el)) return;
      if (label === "post" && el.props.post) return el.props;
      const children = React.Children.toArray(el.props.children);
      if (el.type === "button" && children.includes(label)) return el.props;
      for (const child of children) {
        const found = visit(child);
        if (found) return found;
      }
    }
    return visit(render(props));
  }
  return { find, writes, get request() { return request; } };
}

const batch = id => [
  { id, status: "ready", candidates: [{ menuUrl: "post" + id, confident: true, images: ["photo"] }] },
  { id: 3 - id, status: "deferred", candidates: [] },
];

test("same-scope continuation preserves preview and staged patch until success", async () => {
  const ui = setup();
  const first = ui.find("仅预览").onClick();
  ui.request.resolve(batch(1));
  await first;
  const stale = ui.find("补齐已核实项");
  const next = ui.find("预览下一批").onClick();
  assert.equal(ui.find("post")?.post.menuUrl, "post1");
  assert.equal(ui.find("post").busy, true);
  assert.equal(ui.find("补齐已核实项"), undefined);
  await stale.onClick();
  assert.deepEqual(ui.writes, []);
  ui.find("停止").onClick();
  ui.request.resolve(batch(2));
  await next;
  assert.equal(ui.find("post").post.menuUrl, "post1");
  assert.ok(ui.find("补齐已核实项"));
  const retry = ui.find("预览下一批").onClick();
  ui.request.reject(new DOMException("timeout", "TimeoutError"));
  await retry;
  assert.equal(ui.find("post").busy, false);
  await ui.find("补齐已核实项").onClick();
  assert.equal(ui.writes[0][0].id, 1);
  const success = ui.find("预览下一批").onClick();
  ui.request.resolve(batch(2));
  await success;
  assert.equal(ui.find("post").post.menuUrl, "post2");
  await ui.find("补齐已核实项").onClick();
  assert.equal(ui.writes[1][0].id, 2);
});

test("automatic mode writes the new batch while the request is active", async () => {
  const ui = setup();
  const run = ui.find("寻找并补齐品书").onClick();
  ui.request.resolve(batch(1));
  await run;
  assert.equal(ui.writes[0][0].id, 1);
});
