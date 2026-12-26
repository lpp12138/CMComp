import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("reader persists the viewed menu version per booth across reloads", async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-menu079-"));
  t.after(() => rm(cacheDir, { recursive: true, force: true }));
  const server = await createServer({
    cacheDir,
    configFile: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const data = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => data.get(key),
      setItem: (key, value) => data.set(key, value),
    },
  });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else delete globalThis.localStorage;
  });

  const { default: MenuReader } = await server.ssrLoadModule(
    "/src/MenuReader.jsx",
  );
  // Remount the actual reader between actions, collecting the rendered Story props.
  function read(booth) {
    const stories = [];
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node?.props) return;
      if (node.props.toggle && node.props.booth) stories.push(node.props);
      visit(node.props.children);
    }
    function Capture() {
      const reader = MenuReader({ booths: [booth] });
      visit(reader.type(reader.props));
      return null;
    }
    renderToStaticMarkup(createElement(Capture));
    return stories[0];
  }
  const b = {
    id: "a",
    day: 1,
    imageUrl: "https://example.org/1",
    menuUrl: "https://example.org/post",
  };
  const changed = { ...b, imageUrl: "https://example.org/2" };
  read(b).toggle(b.id);
  assert.equal(read({ ...b, note: "new" }).seen, true);
  assert.equal(read({ ...b, day: 2 }).seen, false);
  assert.equal(read(changed).seen, false);
  assert.equal(read({ ...b, menuUrl: "https://example.org/new" }).seen, false);
  data.set("cmcomp.reader.personal.1.unread", "true");
  assert.equal(read(b), undefined);
  assert.ok(read(changed));
  read(changed).toggle(b.id);
  assert.equal(read(changed), undefined);
  assert.ok(read(b));
  data.clear();
  const { personalApi: api } = await import("../src/personal.js");
  const { id } = await api("booths", "POST", { name: "A", day: 1 });
  const upload = (value) =>
    api(
      "booths/" + id + "/image",
      "POST",
      new Blob([value], { type: "image/png" }),
    );
  await upload("first");
  const [photo] = (await api("team")).booths;
  read(photo).toggle(photo.id);
  const { personalApi: reload } = await import("../src/personal.js?reload079");
  const [loaded] = (await reload("team")).booths;
  assert.notEqual(loaded.imageUrl, photo.imageUrl);
  assert.equal(read(loaded).seen, true);
  assert.equal(read({ ...loaded, imageUrl: b.imageUrl }).seen, false);
  read(loaded).toggle(loaded.id);
  assert.equal(read(loaded).seen, false);
  read(loaded).toggle(loaded.id);
  await upload("second");
  assert.equal(read((await api("team")).booths[0]).seen, false);
  data.set("cmcomp.reader.personal.1.seen", '["a"]');
  assert.equal(read(changed).seen, false);
});
