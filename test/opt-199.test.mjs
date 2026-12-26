import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("macOS icon build resizes once per pixel size and packs all ten variants", {
  skip: process.platform !== "darwin"
}, t => {
  const app = mkdtempSync(join(tmpdir(), "cmcomp-icons-"));
  t.after(() => rmSync(app, { recursive: true, force: true }));
  const script = readFileSync(new URL("../mac/build.sh", import.meta.url), "utf8");
  const icons = script.match(/^icons=\$\(mktemp[^]*?^iconutil .+$/m)?.[0];
  assert.ok(icons, "Missing mac/build.sh icon generation block");
  execFileSync("/bin/bash", ["-ec", `
    app="$1"
    mkdir -p "$app/Contents/Resources"
    sips() {
      echo "$2" >> "$app/sizes"
      /usr/bin/sips "$@"
    }
    ${icons}
    iconutil -c iconset "$app/Contents/Resources/CMComp.icns" -o "$app/result.iconset"
  `, "icons", app], { cwd: new URL("../mac/", import.meta.url) });

  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const file = `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`;
      const png = readFileSync(join(app, "result.iconset", file));
      assert.equal(png.readUInt32BE(16), size * scale, file);
      assert.equal(png.readUInt32BE(20), size * scale, file);
    }
  }
  const sizes = readFileSync(join(app, "sizes"), "utf8").trim().split("\n").map(Number);
  assert.deepEqual(sizes.sort((a, b) => a - b), [16, 32, 64, 128, 256, 512, 1024]);
});
