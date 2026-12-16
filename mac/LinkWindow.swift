import AppKit
import WebKit

// A separate web view keeps the directory, map position and open detail intact.
@MainActor
final class LinkWindow: NSWindow, WKUIDelegate, WKNavigationDelegate, NSWindowDelegate {
    let page = WKWebView()
    var onClose: (() -> Void)?
    private let back = NSButton()
    private let forward = NSButton()

    init() {
        let screen = NSScreen.main?.visibleFrame.size ?? NSSize(width: 900, height: 900)
        super.init(contentRect: NSRect(x: 0, y: 0, width: min(880, screen.width - 48),
            height: min(930, screen.height - 72)), styleMask: [.titled, .closable, .resizable, .miniaturizable],
            backing: .buffered, defer: false)
        isReleasedWhenClosed = false
        minSize = NSSize(width: 360, height: 420)
        delegate = self
        page.navigationDelegate = self
        page.uiDelegate = self
        page.allowsBackForwardNavigationGestures = true
        let controls = NSStackView()
        for (button, image, action) in [
            (back, "chevron.left", #selector(goBack)),
            (forward, "chevron.right", #selector(goForward)),
            (NSButton(), "arrow.clockwise", #selector(reloadPage)),
            (NSButton(), "doc.on.doc", #selector(copyURL))
        ] {
            button.image = NSImage(systemSymbolName: image, accessibilityDescription: nil)
            button.bezelStyle = .rounded
            button.target = self
            button.action = action
            controls.addArrangedSubview(button)
        }
        controls.edgeInsets = NSEdgeInsets(top: 4, left: 8, bottom: 4, right: 8)
        let stack = NSStackView(views: [controls, page])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 0
        page.widthAnchor.constraint(equalTo: stack.widthAnchor).isActive = true
        contentView = stack
        center()
    }
    func show(_ url: URL) {
        title = url.host ?? "CMComp"
        page.load(URLRequest(url: url))
        makeKeyAndOrderFront(nil)
    }
    @objc private func goBack() { page.goBack() }
    @objc private func goForward() { page.goForward() }
    @objc private func reloadPage() { page.reload() }
    @objc private func copyURL() {
        guard let url = page.url else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(url.absoluteString, forType: .string)
    }
    func windowWillClose(_ notification: Notification) {
        page.stopLoading()
        onClose?()
    }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        title = page.url?.host ?? "CMComp"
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
