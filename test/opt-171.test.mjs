import test from "node:test";
import assert from "node:assert/strict";
import { bindAndroidBack } from "../src/androidBack.js";

function webView() {
  const host = new EventTarget();
  host.document = { querySelector: () => null };
  const back = () =>
    host.dispatchEvent(new Event("cmcomp-back", { cancelable: true }));
  return { host, back };
}

test("Android Back closes only the focused preview, then details and page before native fallback", () => {
  const { host, back } = webView();
  const layers = ["preview", "detail", "page"];
  const detail = { requestClose: () => assert.equal(layers.shift(), "detail") };
  const preview = {
    requestClose() {
      assert.equal(layers.shift(), "preview");
      host.document.activeElement = null;
    },
  };
  host.document.activeElement = { closest: () => preview };
  host.document.querySelector = (selector) =>
    selector === "dialog[open]" && layers.includes("detail") ? detail : null;
  const detach = bindAndroidBack(host, () => layers.shift() === "page");
  assert.equal(back(), false);
  assert.deepEqual(layers, ["detail", "page"]);
  assert.equal(back(), false);
  assert.deepEqual(layers, ["page"]);
  assert.equal(back(), false);
  assert.equal(back(), true);
  detach();
  layers.push("page");
  assert.equal(back(), true);
  assert.deepEqual(layers, ["page"]);
});

test("older WebViews preserve dialog cancellation and never navigate under a locked form", () => {
  const { host, back } = webView();
  const dialog = new EventTarget();
  let closed = 0;
  dialog.close = () => closed++;
  dialog.addEventListener("cancel", (event) => event.preventDefault(), {
    once: true,
  });
  host.document.activeElement = { closest: () => dialog };
  bindAndroidBack(host, () => assert.fail("unexpected page navigation"));
  assert.equal(back(), false);
  assert.equal(closed, 0);
  assert.equal(back(), false);
  assert.equal(closed, 1);
});

test("Android Back targets the file dialog even when its buttons lose focus during a transfer", () => {
  const { host, back } = webView();
  let requested = 0;
  host.document.activeElement = {
    closest: () => ({
      requestClose: () => assert.fail("closed the parent form"),
    }),
  };
  host.document.querySelector = (selector) =>
    selector === "dialog.native-output[open]"
      ? { requestClose: () => requested++ }
      : null;
  bindAndroidBack(host, () => assert.fail("unexpected navigation"));
  assert.equal(back(), false);
  assert.equal(requested, 1);
});
