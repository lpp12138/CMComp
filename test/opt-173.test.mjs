import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("Android catalog timeout checks whether the dialog is showing when it fires", (t) => {
  const java = process.env.JAVA_HOME
    ? join(process.env.JAVA_HOME, "bin", "java")
    : "java";
  try {
    const version = execFileSync(
      process.env.JAVA_HOME
        ? join(process.env.JAVA_HOME, "bin", "javac")
        : "javac",
      ["-version"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    if (!(Number.parseInt(version.split(" ")[1]) >= 11))
      return t.skip("Requires JDK 11 or later");
  } catch {
    return t.skip("Requires a JDK");
  }
  const dir = mkdtempSync(join(tmpdir(), "cmcomp-173-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = readFileSync(
    "android/app/src/main/java/io/github/cmcomp/app/CircleSession.java",
    "utf8",
  );
  const fields = source.match(
    /(?:AlertDialog login;|final Runnable timeout = [^;]+;)/g,
  );
  const fail = source.match(/void fail\(String message\) \{[^}]+\}/)[0];
  const file = join(dir, "TimeoutProbe.java");
  // Run the reader's real callback and rejection logic with a controllable dialog.
  writeFileSync(
    file,
    `class TimeoutProbe {
    static class AlertDialog {
      boolean visible;
      boolean isShowing() { return visible; }
    }
    ${fields.join("\n")}
    boolean loading;
    TimeoutProbe pending;
    TimeoutProbe take() { pending = null; return this; }
    void reject(String message) { System.out.println(message); }
    ${fail}
    void fire() {
      pending = this;
      loading = true;
      timeout.run();
      if (loading || pending != null) throw new AssertionError();
      timeout.run();
    }
    public static void main(String[] args) {
      TimeoutProbe reader = new TimeoutProbe();
      reader.fire();
      reader.login = new AlertDialog();
      reader.login.visible = true;
      reader.fire();
      reader.login.visible = false;
      reader.fire();
    }
  }`,
  );
  const network = "官网加载超时，请检查网络后重试";
  assert.deepEqual(
    execFileSync(java, [file], { encoding: "utf8" }).trim().split(/\r?\n/),
    [network, "官网加载超时，请在目录窗口查看", network],
  );
});
