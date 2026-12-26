import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

test("static cache revalidates the shell and retains only hashed assets across releases", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "cmcomp-cache-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await copyFile(
    new URL("../server.mjs", import.meta.url),
    join(root, "server.mjs"),
  );
  const { createApp } = await import(pathToFileURL(join(root, "server.mjs")));
  const dist = join(root, "dist");
  await mkdir(join(dist, "assets"), { recursive: true });
  for (const path of [
    "index.html",
    "sw.js",
    "assets/app.js",
    "assets/index-Abc_0123.js",
    "assets/core-0123ABCD.css",
  ])
    await writeFile(join(dist, path), "first");
  const server = createApp(undefined, { CMCOMP_MODE: "web" });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const get = (path, options) =>
    fetch("http://127.0.0.1:" + server.address().port + path, options);
  const page = await get("/");
  assert.equal(await page.text(), "first");
  const tag = page.headers.get("etag");
  assert.match(tag, /^W\//);
  const headers = { "If-None-Match": '"unrelated", ' + tag.slice(2) };
  const hit = await get("/index.html", { headers });
  assert.equal(hit.status, 304);
  assert.equal(hit.headers.get("etag"), tag);
  assert.equal(await hit.text(), "");
  await writeFile(join(dist, "index.html"), "other");
  assert.equal(await (await get("/", { headers })).text(), "other");
  for (const path of ["/", "/index.html", "/sw.js", "/assets/app.js"])
    assert.equal((await get(path)).headers.get("cache-control"), "no-cache");
  for (const path of [
    "/assets/index-Abc_0123.js",
    "/assets/core-0123ABCD.css",
  ]) {
    const asset = await get(path, { method: "HEAD" });
    assert.match(asset.headers.get("cache-control"), /immutable/);
    assert.equal(asset.headers.get("content-length"), "5");
    assert.equal(await asset.text(), "");
  }
  assert.equal(
    (await get("/api/config")).headers.get("cache-control"),
    "no-store",
  );
});
