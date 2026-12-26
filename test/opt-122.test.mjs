import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformWithOxc } from "vite";
import { dayNumbers } from "../src/events.js";

// Run the actual nested renderer and its handlers without mounting a workspace.
const source = readFileSync(
  new URL("../src/main.jsx", import.meta.url),
  "utf8",
);
const renderer = source.match(/^  function empty\(\) \{[\s\S]*?^  \}/m)[0];
const { code } = await transformWithOxc(renderer, "empty.jsx", {
  jsx: { runtime: "classic" },
});
const empty = new Function(
  "React",
  "MapPin",
  "dayNumbers",
  "tr",
  "t",
  "todays",
  "hasListFilters",
  "date",
  "reset",
  "viewGit",
  code + "\nreturn empty();",
);

function fixture(days, selected) {
  const t = { event: "C109", booths: days.map((day) => ({ day })) };
  const todays = () => t.booths.filter((booth) => booth.day === selected);
  let resets = 0;
  const tree = empty(
    React,
    () => null,
    dayNumbers,
    (s) => s,
    t,
    todays(),
    todays().length > 0,
    (day) => {
      selected = day;
    },
    () => {
      resets++;
    },
    false,
  );
  const buttons = React.Children.toArray(tree.props.children).filter(
    (child) => child.type === "button",
  );
  return {
    html: renderToStaticMarkup(tree),
    buttons,
    todays,
    resets: () => resets,
  };
}

test("empty day offers the populated date with exact booth count in either direction", () => {
  for (const target of [1, 2]) {
    const view = fixture([target, target], 3 - target);
    assert.match(view.html, /这一天还没有摊位/);
    assert.doesNotMatch(view.html, /没有符合条件的摊位/);
    const switches = view.buttons.filter(
      (button) => button.props.className === "primary",
    );
    assert.equal(switches.length, 1);
    assert.ok(
      renderToStaticMarkup(switches[0]).includes(`Day ${target} · 2 个摊位`),
    );
    switches[0].props.onClick();
    assert.equal(view.todays().length, 2);
    assert.equal(view.resets(), 1);
  }
});

test("filtered-out booths on the selected date leave reset to the list header", () => {
  const view = fixture([1, 2], 1);
  assert.match(view.html, /没有符合条件的摊位/);
  assert.doesNotMatch(view.html, /Day 2/);
  assert.equal(view.buttons.length, 0);
  assert.equal(view.resets(), 0);
});
