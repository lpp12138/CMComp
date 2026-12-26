import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import config from "../vite.config.js";

test("production builds exclude legacy private catalog assets", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "cmcomp-build-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "public/companies"), { recursive: true });
  await writeFile(join(root, "public/companies/private.png"), "synthetic");
  await writeFile(join(root, "index.html"), "<title>asset test</title>");
  await build({
    ...config({ mode: "production" }),
    root,
    configFile: false,
    logLevel: "error",
  });
  const files = await readdir(join(root, "dist"));
  assert.ok(!files.includes("companies"));
  for (const file of ["sw.js", "logo.svg", "icon-512.png"])
    assert.ok(files.includes(file));
});
