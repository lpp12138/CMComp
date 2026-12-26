import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CheckCircle2, CircleAlert, Info } from "lucide-react";
import { transformWithOxc } from "vite";

const source = await readFile(
  new URL("../src/main.jsx", import.meta.url),
  "utf8",
);
const notify = source.match(/function notify\([^]*?\n  }/)[0];
const link = source.match(/<LinkPreview\s+notify=\{([^]*?)\}\s*\/>/)[1];
const offline = source.match(/notify\(\s*"离线 · "[^]*?\);/)[0];
const status = source
  .slice(source.lastIndexOf("</dialog>") + 9)
  .split("</>")[0];
const { code } = await transformWithOxc(
  `function render(action, busy, modal, upgradeBlocked = false) {
    const upgradeNotice = null;
    let notice = "", pending = 2;
    const tr = text => text;
    const noticeTimer = {}, tell = value => notice = value;
    const clearTimeout = () => {}, setTimeout = () => {};
    ${notify}
    if (action === "link") (${link})();
    if (action === "offline") { ${offline} }
    if (action === "success") notify("已链接");
    return <>${status}</>;
  }`,
  "toast.jsx",
  { jsx: { runtime: "classic" } },
);
const render = Function(
  "React",
  "CheckCircle2",
  "CircleAlert",
  "Info",
  code + "\nreturn render;",
)(React, CheckCircle2, CircleAlert, Info);
const html = (...args) => renderToStaticMarkup(render(...args));

test("link failure, pending sync and success show distinct icons", () => {
  const error = html("link");
  assert.match(error, /无法在应用内打开链接/);
  assert.match(error, /lucide-circle-alert/);
  assert.match(html("offline"), /lucide-info/);
  assert.match(html("success"), /lucide-circle-check/);
});

test("one live region remains across idle, saving, dialog and notice", () => {
  for (const state of [
    html(),
    html("", true),
    html("", true, "edit"),
    html("link"),
  ]) {
    assert.equal(state.match(/role="status"/g)?.length, 1);
    assert.match(state, /aria-atomic="true"/);
  }
  assert.doesNotMatch(html(), /class="toast"/);
  assert.match(html("link", true), /正在保存…/);
  assert.doesNotMatch(html("link", true, "edit"), /正在保存|无法在应用/);
  assert.doesNotMatch(html("link", false, "", true), /class="toast"/);
});
