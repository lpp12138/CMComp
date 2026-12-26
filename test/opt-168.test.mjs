import test from "node:test";
import assert from "node:assert/strict";

globalThis.webkit = { messageHandlers: { bridge: {} } };
globalThis.Capacitor = {
  PluginHeaders: [
    { name: "CMCompFiles", methods: [{ name: "save", rtype: "promise" }] },
  ],
};
const { saveBackup } = await import("../src/saveBackup.js");
const backup = { workspace: { name: "東京 💡" } };

test("native backup waits for the document picker and validates its result", async () => {
  const { promise, resolve } = Promise.withResolvers();
  let called = false;
  Capacitor.nativePromise = (plugin, method, options) => {
    called = true;
    assert.equal(plugin, "CMCompFiles");
    assert.equal(method, "save");
    assert.match(options.name, /^CMComp-personal-\d{4}-\d\d-\d\d\.json$/);
    assert.equal(options.mimeType, "application/json");
    assert.deepEqual(JSON.parse(options.text), backup);
    return promise;
  };
  let settled = false;
  const saving = saveBackup(backup).finally(() => (settled = true));
  await new Promise(setImmediate);
  assert.ok(called);
  assert.equal(settled, false);
  resolve({ status: "saved" });
  assert.equal(await saving, "saved");
  Capacitor.nativePromise = async () => ({ status: "cancelled" });
  assert.equal(await saveBackup(backup), "cancelled");
  for (const response of [undefined, {}, { status: "failed" }]) {
    Capacitor.nativePromise = async () => response;
    await assert.rejects(saveBackup(backup));
  }
  Capacitor.nativePromise = async () => {
    throw Error("disk full");
  };
  await assert.rejects(saveBackup(backup));
});

test("web backup downloads UTF-8 JSON without claiming a confirmed save", async (t) => {
  delete globalThis.webkit;
  let link, blob, revoked;
  globalThis.document = {
    createElement: () => ({
      click() {
        link = this;
      },
    }),
  };
  t.mock.method(URL, "createObjectURL", (value) => {
    blob = value;
    return "blob:test";
  });
  t.mock.method(URL, "revokeObjectURL", (url) => (revoked = url));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  assert.equal(await saveBackup(backup), "requested");
  assert.match(link.download, /\.json$/);
  assert.equal(link.href, "blob:test");
  assert.equal(blob.type, "application/json");
  assert.deepEqual(JSON.parse(await blob.text()), backup);
  assert.equal(revoked, undefined);
  t.mock.timers.tick(30000);
  assert.equal(revoked, link.href);
  delete globalThis.document;
});

test("CirclePanel reports actual export outcomes without switching workspaces", async () => {
  const { readFileSync } = await import("node:fs");
  const { runInNewContext } = await import("node:vm");
  const { parse } = await import("@babel/parser");
  const source = readFileSync(
    new URL("../src/Buyer.jsx", import.meta.url),
    "utf8",
  );
  const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
  function exportClick(node) {
    if (!node || typeof node !== "object") return;
    if (
      node.type === "JSXElement" &&
      node.children.some(
        (c) => c.type === "JSXText" && c.value.trim() === "导出个人备份",
      )
    )
      return node.openingElement.attributes.find(
        (a) => a.name?.name === "onClick",
      ).value.expression;
    for (const child of Object.values(node)) {
      const handler = exportClick(child);
      if (handler) return handler;
    }
  }
  const handler = exportClick(ast);
  for (const [status, expected] of [
    ["saved", /已保存/],
    ["cancelled", /已取消/],
    ["requested", /浏览器/],
    ["error", /保存失败/],
  ]) {
    let message;
    const click = runInNewContext(source.slice(handler.start, handler.end), {
      run: (fn) => fn(),
      personalApi: (action) => {
        assert.equal(action, "backup");
        return backup;
      },
      setExportStatus: (value) => (message = value),
      tr: (value) => value,
      saveBackup: async (data) => {
        if (data !== backup) return "unexpected";
        if (status === "error") throw Error("disk full");
        return status;
      },
    });
    await click();
    assert.match(message, expected);
  }
});
