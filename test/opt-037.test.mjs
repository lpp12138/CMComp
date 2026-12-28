import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformWithOxc } from "vite";

const source = readFileSync(
  new URL("../src/Circles.jsx", import.meta.url),
  "utf8",
);
const { code } = await transformWithOxc(
  source.slice(source.indexOf("function Directory(")),
  "Directory.jsx",
  { jsx: { runtime: "classic" } },
);

function directory(feedOverrides = {}, filter = {}, online = true) {
  const calls = [];
  const stub = () => null;
  const buttons = [];
  // Capture handlers as React renders the directory. Static HTML alone
  // cannot exercise the callbacks for retry, paging and filter reset.
  const bindings = {
    React: {
      ...React,
      createElement(type, ...args) {
        const element = React.createElement(type, ...args);
        if (type === "button") buttons.push(element.props);
        return element;
      },
    },
    localStorage: {},
    directoryInset: () => 0,
    DirectoryBookmarks: stub,
    CatalogViewControls: stub,
    useCatalogView: () => ({ size: "large", prCount: 3 }),
    useDirectoryPosition: () => ({ count: 40, shown: [] }),
    useState: React.useState,
    useRef: React.useRef,
    useLayoutEffect: React.useLayoutEffect,
    useEndScroll: stub,
    eventKey: String,
    tr: (text) => text,
    activeEvent: () => "C109",
    boothQuery: (query) => query === "A01a" && { day: 1 },
    WebCatalog: stub,
    Discovery: stub,
    CatalogGrid: stub,
    PlacementSummary: stub,
    Countdown: stub,
    X: stub,
  };
  const Directory = new Function(
    ...Object.keys(bindings),
    code + "\nreturn Directory;",
  )(...Object.values(bindings));
  const tree = React.createElement(Directory, {
    online,
    cachedDirectory: !online,
    booths: [{}],
    onQuery: (value) => calls.push(value),
    results: [],
    items: [],
    filter,
    change: (value) => calls.push(value),
    feed: {
      keyword: "test",
      day: 1,
      hasMoreCached: () => true,
      revealMoreCached: () => calls.push("cached"),
      retryDirectory: () => calls.push("retry"),
      setKeyword: (value) => calls.push(value),
      searchDirectory: (...args) => calls.push(args),
      next: () => calls.push("next"),
      ...feedOverrides,
    },
  });
  return {
    html: renderToStaticMarkup(tree),
    buttons: (label) => buttons.filter((button) => button.children === label),
    calls,
  };
}

test("online empty directory distinguishes more pages and clears active filters once", () => {
  for (const message of ["", "当前屏幕没有社团"]) {
    for (const more of [true, false]) {
      const view = directory(
        { message, more },
        { marked: true, order: "name" },
      );
      assert.match(view.html, more ? /本屏无匹配/ : /已无匹配/);
      assert.doesNotMatch(view.html, more ? /已无匹配/ : /本屏无匹配/);
      assert.equal(view.buttons("加载下一屏").length, Number(more));
      if (more) view.buttons("加载下一屏")[0].onClick();
      assert.equal(view.buttons("清除筛选").length, 1);
      assert.equal(view.buttons("清空").length, 0);
      view.buttons("清除筛选")[0].onClick();
      assert.deepEqual(view.calls, [
        ...(more ? ["next"] : []),
        "",
        ["", 0],
        { order: "name" },
      ]);
    }
  }
});

test("online empty directory does not obscure pending, placement or error states", () => {
  for (const feed of [
    { waiting: true },
    { busy: true },
    { until: 1 },
    { placement: true, keyword: "A01a" },
    { message: "连接中断" },
  ]) {
    const view = directory(feed);
    assert.doesNotMatch(view.html, /本屏无匹配|已无匹配/);
    if (feed.message) assert.match(view.html, /连接中断/);
  }
  assert.equal(
    directory({ keyword: "", day: 0 }).buttons("清除筛选").length,
    0,
  );
});

test("retryable official response and offline paging keep their own actions", () => {
  const failure = directory({ retryList: true, message: "官网返回了其他页面" });
  assert.doesNotMatch(failure.html, /本屏无匹配|已无匹配/);
  failure.buttons("重试")[0].onClick();
  assert.deepEqual(failure.calls, ["retry"]);

  const cached = directory({}, { query: "test" }, false);
  assert.doesNotMatch(cached.html, /本地没有匹配的社团|本屏无匹配|已无匹配/);
  cached.buttons("加载下一屏")[0].onClick();
  cached.buttons("清除筛选")[0].onClick();
  assert.deepEqual(cached.calls, ["cached", "", {}]);
  const end = directory({ hasMoreCached: () => false }, { query: "test" }, false);
  assert.match(end.html, /本地没有匹配的社团/);
  assert.equal(end.buttons("清除筛选").length, 1);
});
