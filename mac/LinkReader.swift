import AppKit
import WebKit

// Keep the main web view mounted, including its active dialog and map.
@MainActor
final class Workspace: NSSplitView, NSSplitViewDelegate {
    let local: WKWebView
    private(set) var reader: LinkReader?
    private var preferredWidth: CGFloat = 490
    private var compact: Bool { bounds.width < 840 }

    init(local: WKWebView) {
        self.local = local
        super.init(frame: local.frame)
        isVertical = true
        dividerStyle = .thin
        addArrangedSubview(local)
        delegate = self
    }
    required init?(coder: NSCoder) { fatalError() }

    @discardableResult func presentReader() -> LinkReader {
        if let reader { return reader }
        let panel = LinkReader()
        panel.onClose = { [weak self] in self?.closeReader() }
        reader = panel
        addArrangedSubview(panel)
        arrange()
        return panel
    }
    func closeReader() {
        guard let reader else { return }
        reader.page.stopLoading()
        reader.removeFromSuperview()
        self.reader = nil
        arrange()
        window?.makeFirstResponder(local)
    }
    private func arrange() {
        guard let reader else {
            local.frame = bounds
            return
        }
        let width = compact ? bounds.width : min(preferredWidth, bounds.width - 460 - dividerThickness)
        local.frame = NSRect(x: 0, y: 0, width: compact ? 0 : bounds.width - width - dividerThickness,
                             height: bounds.height)
        reader.frame = NSRect(x: bounds.width - width, y: 0, width: width, height: bounds.height)
    }
    func splitView(_ splitView: NSSplitView, resizeSubviewsWithOldSize oldSize: NSSize) {
        arrange()
    }
    func splitView(_ splitView: NSSplitView, constrainMinCoordinate proposedMinimumPosition: CGFloat,
                   ofSubviewAt dividerIndex: Int) -> CGFloat { compact ? 0 : 460 }
    func splitView(_ splitView: NSSplitView, constrainMaxCoordinate proposedMaximumPosition: CGFloat,
                   ofSubviewAt dividerIndex: Int) -> CGFloat {
        compact ? 0 : bounds.width - 360 - dividerThickness
    }
    func splitViewDidResizeSubviews(_ notification: Notification) {
        if !compact, let reader, NSApp.currentEvent?.type == .leftMouseDragged,
           reader.frame.width >= 360 {
            preferredWidth = reader.frame.width
        }
    }
}

@MainActor
final class LinkReader: NSView, WKUIDelegate, WKNavigationDelegate {
    let page = WKWebView()
    var onClose: (() -> Void)?
    private let host = NSTextField(labelWithString: "")
    private let back = NSButton()
    private let forward = NSButton()
    private let controls = NSStackView()
    private let retry = NSButton(title: "", target: nil, action: nil)
    private(set) var retryURL: URL? {
        didSet {
            retry.isHidden = retryURL == nil
            retry.title = retryURL.map { "加载失败，重试 " + $0.absoluteString } ?? ""
            retry.toolTip = retryURL?.absoluteString
            needsLayout = true
        }
    }
    private var urlObservation: NSKeyValueObservation?
    private var loadingObservation: NSKeyValueObservation?
    // A provisional load may fail while the previous document stays visible.
    private(set) var committedURL: URL? {
        didSet {
            host.stringValue = committedURL?.host ?? "CMComp"
            host.toolTip = committedURL?.absoluteString
        }
    }

    init() {
        super.init(frame: .zero)
        PageMetrics.install(page, slot: "link")
        page.navigationDelegate = self
        page.uiDelegate = self
        page.allowsBackForwardNavigationGestures = true
        // History API and fragment changes skip didCommit. A fragment opened
        // through load(_:) can update url before the history item changes.
        urlObservation = page.observe(\.url) { [weak self] _, _ in
            MainActor.assumeIsolated { self?.syncHistory() }
        }
        loadingObservation = page.observe(\.isLoading) { [weak self] _, _ in
            MainActor.assumeIsolated { self?.syncHistory() }
        }
        host.lineBreakMode = .byTruncatingMiddle
        host.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        host.setContentHuggingPriority(.defaultLow, for: .horizontal)
        controls.spacing = 4
        controls.edgeInsets = NSEdgeInsets(top: 4, left: 6, bottom: 4, right: 6)
        for (button, image, label, action) in [
            (back, "chevron.left", "后退", #selector(goBack)),
            (forward, "chevron.right", "前进", #selector(goForward)),
            (NSButton(), "arrow.clockwise", "刷新", #selector(reloadPage)),
            (NSButton(), "doc.on.doc", "复制链接", #selector(copyURL)),
            (NSButton(), "xmark", "关闭", #selector(close))
        ] {
            if image == "doc.on.doc" { controls.addArrangedSubview(host) }
            button.image = NSImage(systemSymbolName: image, accessibilityDescription: label)
            button.toolTip = label
            button.bezelStyle = .rounded
            button.target = self
            button.action = action
            controls.addArrangedSubview(button)
        }
        back.isEnabled = false
        forward.isEnabled = false
        retry.target = self
        retry.action = #selector(retryFailedPage)
        retry.lineBreakMode = .byTruncatingMiddle
        retry.isHidden = true
        addSubview(retry)
        addSubview(controls)
        addSubview(page)
    }
    required init?(coder: NSCoder) { fatalError() }
    override func layout() {
        super.layout()
        controls.frame = NSRect(x: 0, y: bounds.height - 40, width: bounds.width, height: 40)
        let height = max(0, bounds.height - 40 - (retry.isHidden ? 0 : 30))
        retry.frame = NSRect(x: 6, y: height, width: max(0, bounds.width - 12), height: 30)
        page.frame = NSRect(x: 0, y: 0, width: bounds.width, height: height)
    }
    func show(_ url: URL) {
        retryURL = nil
        page.load(URLRequest(url: url))
    }
    @objc private func goBack() { page.goBack() }
    @objc private func goForward() { page.goForward() }
    @objc func reloadPage() {
        if committedURL == nil, retryURL != nil { retryFailedPage() } else { page.reload() }
    }
    @objc func retryFailedPage() {
        if let retryURL { show(retryURL) }
    }
    @objc func close() { onClose?() }
    @objc private func copyURL() {
        copyLink(to: .general)
    }
    func copyLink(to pasteboard: NSPasteboard) {
        guard let url = committedURL else { return }
        pasteboard.clearContents()
        pasteboard.setString(url.absoluteString, forType: .string)
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(Bridge.allowedNavigation(action.request.url) ? .allow : .cancel)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        Diagnostics.record("terminated", "link")
    }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        Diagnostics.record("commit", "link")
        retryURL = nil
        updateLocation(page.url)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: Error) {
        showFailure(error, fallback: nil)
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showFailure(error, fallback: committedURL)
    }
    private func showFailure(_ error: Error, fallback: URL?) {
        let failure = error as NSError
        guard !(failure.domain == NSURLErrorDomain && failure.code == NSURLErrorCancelled),
              let url = failure.userInfo[NSURLErrorFailingURLErrorKey] as? URL ?? fallback,
              ["https", "http"].contains(url.scheme) else { return }
        Diagnostics.record("navigationFailed", "link", ["code": failure.code])
        retryURL = url
    }
    private func syncHistory() {
        // A provisional URL can appear in page.url even for a rejected load.
        guard committedURL != nil, !page.isLoading,
              let url = page.backForwardList.currentItem?.url, url == page.url else { return }
        if url != committedURL { retryURL = nil }
        updateLocation(url)
    }
    private func updateLocation(_ url: URL?) {
        committedURL = url
        back.isEnabled = page.canGoBack
        forward.isEnabled = page.canGoForward
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, ["https", "http"].contains(url.scheme) {
            page.load(action.request)
        }
        return nil
    }
}
