import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("genre options count the selected day and hall and keep an empty selection clearable", async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), "cmcomp-034-"));
  const server = await createServer({
    cacheDir,
    configFile: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(async () => {
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  });
  const { QuickFilters } = await server.ssrLoadModule("/src/Discovery.jsx");
  const booths = [
    { day: 1, hall: "東１館", genre: "Music" },
    { day: 1, space: "東1A20a", genre: "Music" },
    { day: 2, hall: "东1", genre: "Music" },
    { day: 1, hall: "西2", genre: "Art" },
    { day: 2, hall: "西2", genre: "Book" },
  ];
  const render = (filter) =>
    renderToStaticMarkup(createElement(QuickFilters, { booths, filter }));
  const scoped = render({ day: 1, hall: "东1", genre: "Art" });
  assert.match(scoped, /value="Music">Music \(2\)/);
  assert.match(scoped, /value="Art" selected="">Art \(0\)/);
  assert.match(scoped, /value="">全部题材/);
  assert.doesNotMatch(scoped, /value="Book"/);
  assert.match(render({ day: 0, hall: "东1" }), /Music \(3\)/);
  assert.match(render({ day: 2 }), /Book \(1\)/);
});
