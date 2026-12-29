import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("Mac ⌘R retries a failed local navigation before refreshing the reader", {
  skip: process.platform !== "darwin",
}, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cmcomp-reload-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // Run the real menu action and navigation callbacks in a hidden window.
  // Replace the two network calls with counters in a temporary copy.
  const main = readFileSync(new URL("../mac/main.swift", import.meta.url), "utf8")
    .split("\nMainActor.assumeIsolated {")[0]
    .replace("private var window:", "private var loads = 0, refreshes = 0\n    private var window:")
    .replace("local.load(URLRequest(url: Bridge.local))", "loads += 1")
    .replace("reader.reloadPage()", "_ = reader; refreshes += 1");
  writeFileSync(join(dir, "main.swift"), main + `
extension Companion {
    func exercise() {
        window = NSWindow()
        window.title = "CMComp"
        menus()
        let menu = NSApp.mainMenu!.items[1].submenu!
        let index = menu.items.firstIndex { $0.keyEquivalent == "r" }!
        func reload() { menu.performActionForItem(at: index) }
        reload()
        precondition(loads == 1)
        let reader = workspace.presentReader()
        webView(local, didFailProvisionalNavigation: nil, withError: URLError(.cancelled))
        reload()
        precondition(refreshes == 1 && window.title == "CMComp")
        webView(local, didFailProvisionalNavigation: nil, withError: URLError(.cannotConnectToHost))
        precondition(window.title.contains("⌘R"))
        reload()
        precondition(loads == 2 && refreshes == 1, "reader intercepted local retry")
        webView(local, didFailProvisionalNavigation: nil, withError: URLError(.cancelled))
        reload()
        precondition(loads == 3 && refreshes == 1)
        webView(local, didFinish: nil)
        precondition(window.title == "CMComp" && workspace.reader === reader)
        reload()
        precondition(refreshes == 2 && loads == 3)
        webView(local, didFail: nil, withError: URLError(.networkConnectionLost))
        reload()
        precondition(refreshes == 2 && loads == 4)
        status("CSV")
        webView(local, didFinish: nil)
        precondition(window.title == "CMComp · CSV")
        reload()
        precondition(refreshes == 3 && loads == 4)
    }
}
MainActor.assumeIsolated {
    NSApplication.shared.setActivationPolicy(.prohibited)
    Companion().exercise()
}
`);
  const binary = join(dir, "reload");
  const dependencies = ["Bridge.swift", "Diagnostics.swift", "Session.swift", "LinkReader.swift"];
  for (const file of dependencies) {
    copyFileSync(new URL("../mac/" + file, import.meta.url), join(dir, file));
  }
  execFileSync("swiftc", [
    "-swift-version", "5", ...dependencies,
    join(dir, "main.swift"), "-o", binary,
  ], { cwd: dir });
  execFileSync(binary, [], { cwd: dir });
});
