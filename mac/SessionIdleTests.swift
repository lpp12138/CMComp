import AppKit
import WebKit

// Exercise real detached WKWebViews without accessing sites or presenting UI.
@main
struct SessionIdleTests {
    @MainActor static func main() {
        NSApplication.shared.setActivationPolicy(.prohibited)
        let session = Session()
        func finishRead(_ page: SessionPage) {
            var done = false
            page.run(id: UUID().uuidString, url: nil, script: "", input: [:], show: false) { result, error in
                precondition(error == nil && (result as? [String: String])?["status"] == "idle")
                done = true
            }
            precondition(done)
        }
        let disposable = ["work", "chat", "profile", "post", "detail"]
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
