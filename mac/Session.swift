import AppKit
import WebKit

// The shell alone can ask for a read. Remote pages have their own
// WKUserContentController and share only WebKit's persistent website store.
@MainActor
final class Session: NSObject, WKScriptMessageHandlerWithReply {
    private var pages: [String: SessionPage] = [:]
    // Company and legacy cursors have no restart protocol. A modern
    // directory reader can resume from its verified local order after sleep.
    private(set) var listExpired = false
    // Keep the live infinite-scroll document like an open browser tab.
    // Rebuilding it requires a new trip through every earlier batch.
    private let pressure = DispatchSource.makeMemoryPressureSource(eventMask: [.warning, .critical], queue: .main)
    override init() {
        super.init()
        pressure.setEventHandler { [weak self] in
            self?.releaseUnderPressure()
        }
        pressure.activate()
    }
    deinit { pressure.cancel() }

    func releaseUnderPressure() {
        guard pages["list"]?.resumable == true else { return }
        _ = releaseDirectory()
    }

    func reader(for slot: String, idleDelay: TimeInterval? = nil) -> SessionPage {
        if let existing = pages[slot] { return existing }
        let page = SessionPage(slot: slot, social: ["x", "profile", "post"].contains(slot))
        pages[slot] = page
        if ["profile", "post", "chat", "work", "detail", "list"].contains(slot) {
            page.onIdle = { [weak self, weak page] in
                guard let self, let page, self.pages[slot] === page else { return }
                if slot == "list" { self.listExpired = true }
                self.pages.removeValue(forKey: slot)
            }
            page.directory = slot == "list"
            page.idleDelay = idleDelay ?? (slot == "list" ? nil : 45)
        }
        return page
    }

    var directoryNeedsResume: Bool { listExpired || pages["list"]?.needsResume == true }

    private let catalog = Bundle.main.url(forResource: "catalog-reader", withExtension: "js")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) }
    private let social = Bundle.main.url(forResource: "social-reader", withExtension: "js")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) }

    static func target(slot: String, input: [String: Any], address: String?) -> URL? {
        switch slot {
        case "list", "work", "detail", "companies", "chat":
            guard let address, let url = URL(string: address), url.scheme == "https",
                  url.host == "webcatalog.circle.ms", url.port == nil, url.user == nil, url.password == nil,
                  ["/circle/list", "/booth/list", "/user/favorites"].contains(url.path) ||
                    url.path.range(of: "^/circle/[0-9]+$", options: .regularExpression) != nil else { return nil }
            return url
        case "x": return URL(string: "https://x.com/home")
        case "profile":
            guard let name = input["handle"] as? String,
                  name.range(of: "^[a-zA-Z0-9_]{1,15}$", options: .regularExpression) != nil else { return nil }
            return URL(string: "https://x.com/" + name)
        case "post":
            guard let id = input["status"] as? String,
                  id.range(of: "^[0-9]+$", options: .regularExpression) != nil else { return nil }
            return URL(string: "https://x.com/i/status/" + id)
        default: return nil
        }
    }

    // The frontend retains the order, anchor and URL in its own store.
    // Releasing the detached renderer must never dismiss a sign-in sheet.
    func releaseDirectory() -> Bool {
        guard let page = pages["list"] else { return false }
        guard page.canRelease else {
            // A slow read may still be completing when the frontend's
            // one-shot inactivity timer fires. Retire it once it settles.
            page.releaseAfterRead = { [weak page] in
                guard let page, page.canRelease else { return }
                page.onIdle?()
            }
            return false
        }
        // Like timed eviction, explicit release invalidates watch/next.
        page.onIdle?()
        return true
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, Bridge.isLocal(message.frameInfo.request.url),
              let body = message.body as? [String: Any] else {
            replyHandler(nil, "仅限本机 CMComp"); return
        }
        if body["releaseDirectory"] as? Bool == true {
            replyHandler(releaseDirectory(), nil)
            return
        }
        if let cancel = body["cancel"] as? String {
            for page in pages.values where page.id == cancel { page.cancel() }
            replyHandler(true, nil)
            return
        }
        guard let slot = body["slot"] as? String,
              ["list", "work", "detail", "companies", "chat", "x", "profile", "post"].contains(slot),
              let input = body["input"] as? [String: Any], let id = body["id"] as? String else {
            replyHandler(nil, "无效的网页请求"); return
        }
        let isSocial = ["x", "profile", "post"].contains(slot)
        let action = input["action"] as? String
        let url = Self.target(slot: slot, input: input, address: body["url"] as? String)
        guard let script = isSocial ? social : catalog,
              url != nil || (!isSocial && body["url"] == nil) else {
            replyHandler(nil, "内置网页不可用"); return
        }
        // A long-lived, hidden profile view can stop updating between accounts.
        // Give each tool read a fresh view while keeping the default login store.
        if slot == "profile", input["timeline"] as? Bool == true {
            pages.removeValue(forKey: slot)?.cancel()
        }
        let detail = slot == "work" && action == "mapCuts" &&
            (input["target"] as? [String: Any])?["profileId"] is String
        if slot == "list" {
            if directoryNeedsResume &&
                url == nil && input["directory"] as? Bool == true &&
                (action == "watch" || action == "next") {
                Diagnostics.record("restartRequired", slot)
                replyHandler(["status": "released"], nil)
                return
            }
            // A fresh search has its own cursor. Don't keep a large
            // detached directory in the new view's back/forward history.
            if action == "search", url != nil, pages["list"]?.canRelease == true {
                pages.removeValue(forKey: "list")
            }
            listExpired = false
        }
        let page = reader(for: detail ? "detail" : slot)
        let checkX = slot == "x" && action != "open" && action != "retry"
        page.run(id: id, url: checkX ? nil : url, script: script, input: input,
                 show: slot == "x" || body["show"] as? Bool == true, reply: replyHandler)
    }
}

@MainActor
final class SessionPage: NSObject, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
    typealias Reply = (Any?, String?) -> Void
    private let page = WKWebView(frame: NSRect(x: 0, y: 0, width: 1440, height: 1000))
    private let social: Bool
    private var window: NSWindow?
    private var timeout: DispatchWorkItem?
    fileprivate var directory = false
    fileprivate var resumable = false
    // A cancelled navigation may leave a new document with only its first
    // batch mounted. Never apply the previous document's offset to it.
    private(set) var needsResume = false
    fileprivate var onIdle: (() -> Void)?
    fileprivate(set) var idleDelay: TimeInterval?
    private var eviction: DispatchWorkItem?
    private var pending: Reply?
    private var navigation: WKNavigation?
    private var readOnCommit = false
    private var loaded: (() -> Void)?
    private(set) var id: String?

    private let slot: String
    private var started = 0.0
    private var action = "other"
    init(slot: String, social: Bool) {
        self.slot = slot
        self.social = social
        super.init()
        PageMetrics.install(page, slot: slot)
        page.navigationDelegate = self
        page.uiDelegate = self
        page.allowsBackForwardNavigationGestures = true
    }

    deinit { Diagnostics.record("released", slot) }

    fileprivate var releaseAfterRead: (() -> Void)?
    fileprivate var canRelease: Bool { pending == nil && window == nil }

    private func finish(_ result: Any?, _ error: String? = nil) {
        let data = result as? [String: Any]
        if pending != nil, resumable, error == nil,
           let state = data?["status"] as? String, ["ready", "empty", "login"].contains(state) {
            needsResume = false
        }
        if pending != nil && Diagnostics.enabled {
            let status = data?["status"] as? String ?? data?["stage"] as? String ?? ""
            let known = ["ready", "login", "limited", "idle", "paused", "loading", "wrongEvent"]
            let outcome: String
            if error == "已取消" { outcome = "cancelled" }
            else if error == "网页响应超时，请重试" { outcome = "timeout" }
            else if action == "favorite", let message = data?["error"] as? String,
                    message.hasPrefix("未在官网确认目标社团") { outcome = "unconfirmed" }
            else if action == "favorite", data?["value"] != nil { outcome = "readBack" }
            else if error != nil || data?["error"] != nil { outcome = "failed" }
            else { outcome = known.contains(status) ? status : "other" }
            var metrics = ["ms": Int((ProcessInfo.processInfo.systemUptime - started) * 1000)]
            if directory {
                if let ids = data?["visibleIds"] as? [String] { metrics["rows"] = ids.count }
                if let ids = data?["verifiedIds"] as? [String] { metrics["verified"] = ids.count }
                for flag in ["more", "atStart", "restarted"] {
                    if let value = data?[flag] as? Bool { metrics[flag] = value ? 1 : 0 }
                }
            }
            Diagnostics.record(action + "." + outcome, slot, metrics)
        }
        let reply = pending
        pending = nil
        id = nil
        loaded = nil
        navigation = nil
        timeout?.cancel()
        timeout = nil
        if let idleDelay, onIdle != nil && window == nil && (!directory || resumable) {
            eviction?.cancel()
            let task = DispatchWorkItem { [weak self] in
                guard let self, self.pending == nil, self.window == nil else { return }
                self.page.stopLoading()
                self.onIdle?()
            }
            eviction = task
            DispatchQueue.main.asyncAfter(deadline: .now() + idleDelay, execute: task)
        }
        let retire = releaseAfterRead
        releaseAfterRead = nil
        retire?()
        reply?(result, error)
    }
    func cancel() {
        if navigation != nil { page.stopLoading() }
        finish(nil, "已取消")
    }
    private func present(action: String?) {
        if let window {
            // Background login checks must not reclaim focus.
            guard action == "open" || action == "retry" else { return }
            if window.isMiniaturized { window.deminiaturize(nil) }
            window.makeKeyAndOrderFront(nil)
            return
        }
        let panel = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 920, height: 760),
                             styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        panel.title = social ? "CMComp · X" : "CMComp · Circle.ms"
        panel.isReleasedWhenClosed = false
        panel.delegate = self
        panel.contentView = page
        panel.center()
        window = panel
        panel.makeKeyAndOrderFront(nil)
    }
    private func dismiss() {
        guard let panel = window else { return }
        panel.delegate = nil
        panel.contentView = nil
        panel.close()
        window = nil
        page.frame = NSRect(x: 0, y: 0, width: 1440, height: 1000)
    }
    func windowWillClose(_ notification: Notification) {
        window?.contentView = nil
        window = nil
        page.stopLoading()
        page.loadHTMLString("", baseURL: nil)
        finish(["status": "idle"])
    }
    func run(id: String, url: URL?, script: String, input: [String: Any], show: Bool, reply: @escaping Reply) {
        releaseAfterRead = nil
        if pending != nil { cancel() }
        eviction?.cancel()
        eviction = nil
        self.id = id
        started = ProcessInfo.processInfo.systemUptime
        let name = input["action"] as? String ?? ""
        action = ["search", "next", "watch", "mapCuts", "resume", "open", "retry", "favorite", "refreshFavorites"].contains(name) ? name : "other"
        var metrics = ["navigate": url == nil ? 0 : 1]
        if directory, let offset = input["offset"] as? Int, offset >= 0 {
            metrics["offset"] = offset
        }
        Diagnostics.record(action + ".start", slot, metrics)
        resumable = input["directory"] as? Bool == true && input["canResume"] as? Bool == true
        if resumable && url != nil { needsResume = true }
        // A background profile view may be throttled before it can scroll.
        if social, input["handle"] != nil {
            page.frame.size.height = input["timeline"] as? Bool == true && input["profileOnly"] as? Bool != true ? 6800 : 1000
        }
        pending = reply
        let deadline = DispatchWorkItem { [weak self] in
            guard let self, self.id == id else { return }
            if self.navigation != nil && self.window == nil { self.page.stopLoading() }
            self.finish(nil, "网页响应超时，请重试")
        }
        timeout = deadline
        let seconds = min(120, max(5, input["connectionSeconds"] as? Int ?? 55))
        DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(seconds), execute: deadline)
        let read = { [weak self] in
            guard let self, self.id == id else { return }
            self.read(id: id, script: script, input: input, show: show)
        }
        if let url {
            let target = input["target"] as? [String: Any]
            readOnCommit = !social && !show && input["action"] as? String == "mapCuts" &&
                (target?["profileId"] is String || target?["visibleCuts"] as? Bool == true)
            loaded = read
            navigation = page.load(URLRequest(url: url, timeoutInterval: max(60, Double(seconds))))
        } else if page.url == nil || page.url?.scheme == "about" {
            finish(["status": "idle"])
        } else if page.isLoading && window != nil {
            finish(social ? ["stage": "loading", "open": true] : ["status": "login"])
        } else { read() }
    }

    private func read(id: String, script: String, input: [String: Any], show: Bool) {
        let trusted = page.url?.scheme == "https" && page.url?.host == (social ? "x.com" : "webcatalog.circle.ms")
        guard trusted else {
            if show { present(action: input["action"] as? String) }
            finish(social ? ["stage": "login", "open": true] : ["status": "login"])
            return
        }
        page.callAsyncJavaScript(script, arguments: ["input": input], in: nil, in: .page) { [weak self] outcome in
            guard let self, self.id == id else { return }
            switch outcome {
            case .success(let value):
                let data = value as? [String: Any]
                let status = data?["status"] as? String
                if status == "ready" || data?["connected"] as? Bool == true {
                    self.dismiss()
                } else if show && (status == "login" || self.social) {
                    self.present(action: input["action"] as? String)
                }
                self.finish(value)
            case .failure(let error):
                self.finish(nil, error.localizedDescription)
            }
        }
    }
    // Both readers wait for the specific cards or profile they need. Don't
    // wait for every unrelated banner and image to finish loading first.
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        guard readOnCommit, navigation === self.navigation,
              webView.url?.host == "webcatalog.circle.ms" else { return }
        let read = loaded
        loaded = nil
        read?()
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard navigation === self.navigation else { return }
        self.navigation = nil
        let read = loaded
        loaded = nil
        read?()
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        Diagnostics.record("terminated", slot)
        if resumable {
            needsResume = true
            if pending != nil { finish(["status": "released"]) }
        }
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if navigation === self.navigation { finish(nil, error.localizedDescription) }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if navigation === self.navigation { finish(nil, error.localizedDescription) }
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(Bridge.allowedNavigation(action.request.url) ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame, let http = response.response as? HTTPURLResponse {
            Diagnostics.record("response", slot, ["http": http.statusCode])
        }
        guard !social, response.isForMainFrame, navigation != nil,
              let http = response.response as? HTTPURLResponse,
              http.url?.host == "webcatalog.circle.ms", http.statusCode == 429 else {
            decisionHandler(.allow)
            return
        }
        finish(["status": "limited", "retryAfter": http.value(forHTTPHeaderField: "Retry-After") ?? ""])
        decisionHandler(.cancel)
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if Bridge.allowedNavigation(action.request.url) { webView.load(action.request) }
        return nil
    }
}
