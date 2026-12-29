import AppKit
import WebKit

// Exercise real detached WKWebViews without accessing sites or presenting UI.
@main
struct SessionIdleTests {
    @MainActor static func main() {
        NSApplication.shared.setActivationPolicy(.prohibited)
        checkImageMetrics()
        let filtered = PageMetrics.counters(["cardFailed": 2, "secret": 123, "imageOK": -1])
        precondition(filtered == ["cardFailed": 2])
        precondition(PageMetrics.counters(["imageOK": "secret"]).isEmpty)
        let log = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let rotated = log.appendingPathExtension("1")
        defer {
            try? FileManager.default.removeItem(at: log)
            try? FileManager.default.removeItem(at: rotated)
        }
        for value in ["one", "two", "end"] {
            Diagnostics.append(Data(value.utf8), to: log, limit: 4)
        }
        precondition((try? String(contentsOf: log, encoding: .utf8)) == "end")
        precondition((try? String(contentsOf: rotated, encoding: .utf8)) == "two")
        let permissions = try! FileManager.default.attributesOfItem(atPath: log.path)
        precondition(permissions[.posixPermissions] as? Int == 0o600)
        let session = Session()
        func finishRead(_ page: SessionPage) {
            var done = false
            page.run(id: UUID().uuidString, url: nil, script: "", input: [:], show: false) { result, error in
                precondition(error == nil && (result as? [String: String])?["status"] == "idle")
                done = true
            }
            precondition(done)
        }
        let disposable = ["work", "chat", "profile", "post", "detail", "artwork"]
        let persistent = ["list", "companies", "x"]
        var refs: [String: () -> SessionPage?] = [:]
        for slot in persistent + disposable {
            let page = session.reader(for: slot, idleDelay: 0.4)
            refs[slot] = { [weak page] in page }
            finishRead(page)
            precondition(session.reader(for: slot) === page)
        }
        RunLoop.main.run(until: Date().addingTimeInterval(0.25))
        finishRead(session.reader(for: "post", idleDelay: 0.4))
        RunLoop.main.run(until: Date().addingTimeInterval(0.23))
        precondition(refs["post"]!() != nil)
        RunLoop.main.run(until: Date().addingTimeInterval(0.35))
        for slot in persistent { precondition(refs[slot]!() === session.reader(for: slot)) }
        precondition(!session.listExpired)
        precondition(session.releaseDirectory())
        precondition(session.listExpired)
        precondition(refs["list"]!() == nil && !session.releaseDirectory())
        // about:blank has no external traffic. Cancel before navigation
        // completes, exactly as a user would when leaving the directory.
        let repairs = session.reader(for: "work")
        let detail = session.reader(for: "detail")
        let artwork = session.reader(for: "artwork")
        precondition(detail !== repairs && artwork !== detail && artwork !== repairs)
        var stopped = Set<String>()
        for (key, page) in [("work", repairs), ("detail", detail), ("artwork", artwork)] {
            page.run(id: key, url: URL(string: "about:blank"), script: "",
                     input: ["action": "mapCuts"], show: false) { _, error in
                precondition(error != nil)
                stopped.insert(key)
            }
        }
        precondition(stopped.isEmpty)
        artwork.cancel()
        precondition(stopped == ["artwork"] && detail.id == "detail" && repairs.id == "work")
        detail.cancel()
        precondition(stopped == ["artwork", "detail"] && repairs.id == "work")
        repairs.cancel()
        precondition(stopped == ["artwork", "detail", "work"])
        let deferred = Session()
        let busy = deferred.reader(for: "list")
        var cancelled = false
        busy.run(id: "pending", url: URL(string: "about:blank"), script: "", input: [:], show: false) {
            _, error in cancelled = error != nil
        }
        precondition(!deferred.releaseDirectory())
        precondition(!deferred.listExpired)
        precondition(deferred.reader(for: "list") === busy)
        busy.cancel()
        precondition(cancelled && deferred.listExpired)
        precondition(deferred.reader(for: "list") !== busy)
        // A wheel event can supersede the automatic resume after idle
        // eviction before the first reply. A stale offset must not survive.
        let restarted = Session()
        let interrupted = restarted.reader(for: "list")
        precondition(!restarted.directoryNeedsResume)
        interrupted.run(id: "restart", url: URL(string: "about:blank"), script: "",
                        input: ["action": "resume", "directory": true, "canResume": true],
                        show: false) { _, error in precondition(error != nil) }
        interrupted.cancel()
        precondition(interrupted.needsResume)
        precondition(!restarted.listExpired && restarted.directoryNeedsResume)
        let live = Session()
        weak var retained: SessionPage?
        do {
            let page = live.reader(for: "list")
            retained = page
            page.run(id: "live", url: nil, script: "", input: ["directory": true, "canResume": true], show: false) { _, _ in }
            precondition(page.idleDelay == nil)
        }
        precondition(retained != nil && !live.directoryNeedsResume)
        live.releaseUnderPressure()
        precondition(retained == nil && live.directoryNeedsResume)
        weak var sleeping: SessionPage?
        do {
            let list = session.reader(for: "list", idleDelay: 0.15)
            sleeping = list
            list.run(id: "restorable", url: nil, script: "", input: ["directory": true, "canResume": true], show: false) { _, _ in }
        }
        RunLoop.main.run(until: Date().addingTimeInterval(0.35))
        precondition(sleeping == nil)
        finishRead(session.reader(for: "list"))
        for slot in disposable {
            precondition(refs[slot]!() == nil)
            finishRead(session.reader(for: slot))
        }
        print("Detached reader eviction, reuse, renewal and cursor retention passed")
    }
}

// WebKit image loads can skip the window during capture. Exercise the
// isolated world with one valid image and one intentionally broken card.
@MainActor
private final class MetricsProbe: NSObject, WKScriptMessageHandler {
    var counts = [String: Int]()
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        counts.merge(PageMetrics.counters(message.body), uniquingKeysWith: +)
    }
}

@MainActor
private func checkImageMetrics() {
    let probe = MetricsProbe()
    let view = WKWebView()
    let controller = view.configuration.userContentController
    let world = WKContentWorld.world(name: "CMCompMetrics")
    controller.add(probe, contentWorld: world, name: "metrics")
    controller.addUserScript(WKUserScript(source: PageMetrics.script, injectionTime: .atDocumentStart,
                                           forMainFrameOnly: true, in: world))
    view.loadHTMLString("""
        <div class="art"><img src="data:image/png;base64,AA=="></div>
        <span class="cg-images"><img src="data:image/png;base64,AQ=="></span>
        <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==">
        <script>
        window.addEventListener('load', () => window.dispatchEvent(new Event('pagehide')));
        window.dispatchEvent(new CustomEvent('cmcomp:cutRequested', {detail:7}));
        </script>
        """, baseURL: Bridge.local)
    withExtendedLifetime(view) {
        let deadline = Date().addingTimeInterval(10)
        while probe.counts.count < 3 && Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
    }
    precondition(probe.counts == ["cardFailed": 2, "imageOK": 1, "cutRequested": 7])
    print("WebKit image and counter diagnostics passed")
}
