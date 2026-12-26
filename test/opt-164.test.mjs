import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

test("mac login reopens the same window only for explicit actions", {
  skip: process.platform !== "darwin",
}, () => {
  const source = readFileSync("mac/Session.swift", "utf8");
  const present = source.slice(source.indexOf("    private func present("), source.indexOf("    private func dismiss("));
  // Record window calls without bringing any real windows over the user's desktop.
  const probe = `
import Foundation
struct TestRect { init(x: Int, y: Int, width: Int, height: Int) {} }
class NSWindow {
    enum Style { case titled, closable, resizable, miniaturizable }
    enum Backing { case buffered }
    var title = ""
    var isReleasedWhenClosed = true
    weak var delegate: AnyObject?
    var contentView: AnyObject?
    var isMiniaturized = false
    var events: [String] = []
    init(contentRect: TestRect, styleMask: [Style], backing: Backing, defer: Bool) {}
    func center() { events.append("center") }
    func deminiaturize(_ sender: Any?) { events.append("restore"); isMiniaturized = false }
    func makeKeyAndOrderFront(_ sender: Any?) { events.append("front") }
}
class SessionPage {
    var window: NSWindow?
    var social = false
    var page = NSObject()
${present.replaceAll('NSRect(', 'TestRect(')}
    func run() {
        present(action: "open")
        let original = window!
        original.isMiniaturized = true
        present(action: "status")
        present(action: "resume")
        print(original.events)
        present(action: "open")
        print(original.events)
        present(action: "retry")
        print(original.events, window === original, original.contentView === page)
    }
}
SessionPage().run()
`;
  const result = spawnSync("swift", ["-"], { input: probe, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split("\n"), [
    '["center", "front"]',
    '["center", "front", "restore", "front"]',
    '["center", "front", "restore", "front", "front"] true true',
  ]);
});
