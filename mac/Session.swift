import AppKit
import WebKit

// The shell alone can ask for a read. Remote pages have their own
// WKUserContentController and share only WebKit's persistent website store.
@MainActor
final class Session: NSObject, WKScriptMessageHandlerWithReply {
    private var pages: [String: SessionPage] = [:]
    private let catalog = Bundle.main.url(forResource: "catalog-reader", withExtension: "js")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) }
    private let social = Bundle.main.url(forResource: "social-reader", withExtension: "js")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) }

    static func target(slot: String, input: [String: Any], address: String?) -> URL? {
        switch slot {
        case "list", "work", "companies", "chat":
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

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, Bridge.isLocal(message.frameInfo.request.url),
              let body = message.body as? [String: Any] else {
            replyHandler(nil, "仅限本机 CMComp"); return
        }
        if let cancel = body["cancel"] as? String {
            for page in pages.values where page.id == cancel { page.cancel() }
            replyHandler(true, nil)
            return
        }
        guard let slot = body["slot"] as? String,
              ["list", "work", "companies", "chat", "x", "profile", "post"].contains(slot),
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
        let page = pages[slot] ?? SessionPage(social: isSocial)
        pages[slot] = page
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
    private var pending: Reply?
    private var navigation: WKNavigation?
    private var loaded: (() -> Void)?
    private(set) var id: String?

    init(social: Bool) {
        self.social = social
        super.init()
        page.navigationDelegate = self
        page.uiDelegate = self
        page.allowsBackForwardNavigationGestures = true
    }

    private func finish(_ result: Any?, _ error: String? = nil) {
        let reply = pending
        pending = nil
        id = nil
        loaded = nil
        navigation = nil
        timeout?.cancel()
        timeout = nil
        reply?(result, error)
    }
    func cancel() {
        if navigation != nil { page.stopLoading() }
        finish(nil, "已取消")
    }
    private func present() {
        if window != nil { return }
        let panel = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 920, height: 760),
                             styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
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
        if pending != nil { cancel() }
        self.id = id
        pending = reply
        let deadline = DispatchWorkItem { [weak self] in
            guard let self, self.id == id else { return }
            self.finish(nil, "网页响应超时，请重试")
        }
        timeout = deadline
        DispatchQueue.main.asyncAfter(deadline: .now() + 55, execute: deadline)
        let read = { [weak self] in
            guard let self, self.id == id else { return }
            self.read(id: id, script: script, input: input, show: show)
        }
        if let url {
            loaded = read
            navigation = page.load(URLRequest(url: url))
        } else if page.url == nil || page.url?.scheme == "about" {
            finish(["status": "idle"])
        } else if page.isLoading && window != nil {
            finish(social ? ["stage": "loading", "open": true] : ["status": "login"])
        } else { read() }
    }

    private func read(id: String, script: String, input: [String: Any], show: Bool) {
        let trusted = page.url?.scheme == "https" && page.url?.host == (social ? "x.com" : "webcatalog.circle.ms")
        guard trusted else {
            if show { present() }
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
                    self.present()
                }
                self.finish(value)
            case .failure(let error):
                self.finish(nil, error.localizedDescription)
            }
        }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard navigation === self.navigation else { return }
        self.navigation = nil
        let read = loaded
        loaded = nil
        read?()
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
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if Bridge.allowedNavigation(action.request.url) { webView.load(action.request) }
        return nil
    }
}
