import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformWithOxc } from "vite";
import { translateFor } from "../src/i18n.js";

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
  const paging = {};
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
    DirectoryFilters: stub,
    FilterToggle: stub,
    CatalogViewControls: stub,
    useCatalogView: () => ({ size: "large", prCount: 3 }),
    useDirectoryPosition: () => ({ count: 40, shown: [] }),
    useState: React.useState,
    useRef: React.useRef,
    useLayoutEffect: React.useLayoutEffect,
    useEndScroll(more, busy) {
      Object.assign(paging, { more, busy });
      return null;
    },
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
    paging,
    buttons: (label) => buttons.filter((button) => button.children === label),
    calls,
  };
}

test("a restoring directory can queue one unseen page and exposes progress", () => {
  const feed = {
    more: true,
    paging: true,
    waiting: false,
    busy: true,
    catchingUp: true,
    restoreProgress: { current: 25, total: 51 },
  };
  const view = directory(feed);
  assert.match(view.html, /正在恢复官网目录 25 \/ 51/);
  assert.match(view.html, /role="progressbar"/);
  assert.match(view.html, /aria-valuenow="25" aria-valuemax="51"/);
  const button = view.buttons("加载下一屏")[0];
  assert.ok(!button.disabled);
  button.onClick();
  assert.deepEqual(view.calls, ["next"]);
  assert.deepEqual(view.paging, { more: true, busy: false });
  const queued = directory({ ...feed, nextQueued: true });
  assert.ok(queued.buttons("正在加载下一屏…")[0].disabled);
  assert.deepEqual(queued.paging, { more: true, busy: true });
  const paused = directory({ ...feed, until: Date.now() + 30000 });
  assert.ok(paused.buttons("正在加载下一屏…")[0].disabled);
  assert.equal(paused.paging.more, false);
  assert.doesNotMatch(paused.html, /正在恢复官网目录/);
});

test("stalled directory pauses automatic reads and retries just the next page", () => {
  const view = directory({ more: true, retryNext: true });
  assert.doesNotMatch(view.html, /本屏无匹配|已无匹配/);
  assert.equal(view.paging.more, false);
  const button = view.buttons("重试加载下一屏")[0];
  assert.ok(!button.disabled);
  button.onClick();
  assert.deepEqual(view.calls, ["next"]);
  for (const key of ["正在恢复官网目录", "官网暂未返回下一页，请稍后重试", "重试加载下一屏"]) {
    for (const lang of ["en", "ko", "ja", "zh-TW"]) {
      assert.notEqual(translateFor(key, lang), key, key + " " + lang);
    }
  }
});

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
        ["", 0, {}],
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
