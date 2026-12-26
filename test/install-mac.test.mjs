import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test(
  "mac install manages an explicit loopback API across installs and remote switches",
  {
    skip: process.platform === "win32",
  },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), "cmcomp-install-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    for (const name of ["scripts", "mac", "bin"]) mkdirSync(join(dir, name));
    copyFileSync(
      new URL("../scripts/install-mac.sh", import.meta.url),
      join(dir, "scripts/install-mac.sh"),
    );
    function stub(path, body) {
      writeFileSync(join(dir, path), "#!/bin/bash\n" + body + "\n", {
        mode: 0o755,
      });
    }
    stub("mac/build.sh", "exit 0");
    stub("bin/npm", "exit 0");
    stub("bin/plutil", 'if [[ "$1" == -extract ]]; then echo "$PWD"; fi');
    stub(
      "bin/launchctl",
      `
case "$1" in
  bootstrap) touch "$HOME/$(basename "$3" .plist)" ;;
  print) test -f "$HOME/$(basename "$2")" ;;
  bootout) rm -f "$HOME/$(basename "$2")" ;;
  kickstart) echo "restarting $3" ;;
esac`,
    );
    stub(
      "bin/curl",
      `
if [[ "$*" == *4318* && ! -e "$HOME/local.cmcomp.team" && -z "$MANUAL" ]]; then exit 7; fi
echo '{"teamServer":""}'`,
    );
    const install = (server, manual = "") =>
      execFileSync("bash", ["scripts/install-mac.sh"], {
        cwd: dir,
        encoding: "utf8",
        env: {
          HOME: dir,
          PATH: join(dir, "bin") + ":" + process.env.PATH,
          TEAM_SERVER: server,
          MANUAL: manual,
        },
      });
    const team = join(dir, "local.cmcomp.team");
    install("http://localhost:4318/");
    assert.ok(existsSync(team));
    assert.match(
      install("http://127.0.0.1:4318"),
      /restarting .*local.cmcomp.team/,
    );
    install("https://example.invalid");
    assert.ok(!existsSync(team));
    install("http://localhost:4318", "1");
    assert.ok(!existsSync(team));
    install("http://127.0.0.1:4318");
    assert.ok(existsSync(team));
  },
);
