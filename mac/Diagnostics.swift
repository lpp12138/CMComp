import Foundation
import WebKit

// Opt in with defaults write local.cmcomp.buyer CMCompDiagnostics -bool true.
// Only emit fixed labels and counters. Never serialize a request, URL or error.
enum Diagnostics {
    static let enabled = UserDefaults.standard.bool(forKey: "CMCompDiagnostics")
    private static let writer = DispatchQueue(label: "local.cmcomp.diagnostics", qos: .utility)
    static let file = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/Logs/CMComp-diagnostics.jsonl")

    static func record(_ event: String, _ slot: String, _ metrics: [String: Int] = [:]) {
        guard enabled else { return }
        let now = Date()
        writer.async {
            var row: [String: Any] = metrics
            row["at"] = ISO8601DateFormatter().string(from: now)
            row["event"] = event
            row["slot"] = slot
            row["pid"] = ProcessInfo.processInfo.processIdentifier
            guard var bytes = try? JSONSerialization.data(withJSONObject: row) else { return }
            bytes.append(10)
            append(bytes, to: file)
        }
    }

    static func append(_ bytes: Data, to url: URL, limit: Int = 4 * 1024 * 1024) {
        let fm = FileManager.default
        do {
            if let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
               size + bytes.count > limit {
                let previous = url.appendingPathExtension("1")
                if fm.fileExists(atPath: previous.path) { try fm.removeItem(at: previous) }
                try fm.moveItem(at: url, to: previous)
            }
            if !fm.fileExists(atPath: url.path) {
                guard fm.createFile(atPath: url.path, contents: nil,
                                    attributes: [.posixPermissions: 0o600]) else { return }
            }
            let handle = try FileHandle(forWritingTo: url)
            defer { try? handle.close() }
            try handle.seekToEnd()
            try handle.write(contentsOf: bytes)
        } catch { /* A logging failure must not interrupt browsing. */ }
    }
}

// The isolated world has no access to the app bridge. Batch image events in
// the renderer so a large directory cannot flood the main thread with IPC.
@MainActor
final class PageMetrics: NSObject, WKScriptMessageHandler {
    private let slot: String
    init(_ slot: String) { self.slot = slot }

    static func install(_ view: WKWebView, slot: String) {
        guard Diagnostics.enabled else { return }
        let controller = view.configuration.userContentController
        let world = WKContentWorld.world(name: "CMCompMetrics")
        controller.add(PageMetrics(slot), contentWorld: world, name: "metrics")
        controller.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart,
                                               forMainFrameOnly: true, in: world))
        Diagnostics.record("created", slot)
    }

    static let keys = ["frontendReady", "delayOver500ms", "imageOK", "imageFailed", "cardOK", "cardFailed", "scriptError",
                       "rejection", "cacheHit", "cacheMiss", "downloadCancelled", "downloadFailed",
                       "cutRequested", "cutRetry", "cutMissing", "cutCancelled", "cutFailed", "cutLimited"]
    static let script = """
    (() => {
      let counts = {}, timer;
      function flush() {
        clearTimeout(timer);
        timer = null;
        if (Object.keys(counts).length) window.webkit.messageHandlers.metrics.postMessage(counts);
        counts = {};
      }
      function add(key, n = 1) {
        counts[key] = (counts[key] || 0) + n;
        timer ??= setTimeout(flush, 3000);
      }
      for (const type of ['load', 'error']) document.addEventListener(type, e => {
        if (e.target instanceof HTMLImageElement) {
          const card = e.target.parentElement?.classList.contains('art');
          add((card ? 'card' : 'image') + (type === 'load' ? 'OK' : 'Failed'));
        }
      }, true);
      window.addEventListener('error', e => { if (e instanceof ErrorEvent) add('scriptError'); });
      window.addEventListener('unhandledrejection', () => add('rejection'));
      window.addEventListener('pagehide', flush);
      document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
      if (location.origin === 'http://127.0.0.1:4317') {
        let last = performance.now();
        document.addEventListener('visibilitychange', () => { last = performance.now(); });
        setInterval(() => {
          const now = performance.now();
          if (!document.hidden && now - last > 1500) add('delayOver500ms');
          last = now;
        }, 1000);
        for (const key of \(keys)) window.addEventListener('cmcomp:' + key, e => {
          if (Number.isSafeInteger(e.detail) && e.detail > 0) add(key, e.detail);
        });
      }
    })()
    """

    static func counters(_ body: Any) -> [String: Int] {
        guard let values = body as? [String: Int] else { return [:] }
        return values.filter { keys.contains($0.key) && (1...1000000).contains($0.value) }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame else { return }
        let counts = Self.counters(message.body)
        if !counts.isEmpty { Diagnostics.record("counts", slot, counts) }
    }
}
