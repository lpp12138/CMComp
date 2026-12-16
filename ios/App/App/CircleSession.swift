import Capacitor
import SafariServices
import UIKit
import WebKit

final class CatalogViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(CircleSession())
    }
}

@objc(CircleSession)
final class CircleSession: CAPPlugin, CAPBridgedPlugin {
    let identifier = "CircleSession"
    let jsName = "CircleSession"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "run", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSocial", returnType: CAPPluginReturnPromise)
    ]

    @objc func openSocial(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let bridge = self.bridge, let caller = bridge.webView?.url,
                  caller.scheme == bridge.config.localURL.scheme,
                  caller.host == bridge.config.localURL.host,
                  caller.port == bridge.config.localURL.port,
                  let host = bridge.viewController,
                  host.presentedViewController == nil,
                  let url = call.getString("url").flatMap(URL.init(string:)),
                  let scheme = url.scheme?.lowercased(),
                  ["http", "https"].contains(scheme), url.host != nil else {
                call.reject("Cannot open link")
                return
            }
            // Keep the app's current dialog and the two catalog sessions in place.
            let browser = SFSafariViewController(url: url)
            browser.dismissButtonStyle = .close
            host.present(browser, animated: true) { call.resolve() }
        }
    }

    // The scrolling directory remains in place while a second view reads
    // a map region or verifies a favorite. Both use WebKit's default store.
    private var pages: [String: CatalogPage] = [:]

    @objc func run(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let bridge = self.bridge, let caller = bridge.webView?.url,
                  caller.scheme == bridge.config.localURL.scheme,
                  caller.host == bridge.config.localURL.host,
                  caller.port == bridge.config.localURL.port,
                  let host = bridge.viewController,
                  let slot = call.getString("slot"), ["list", "work", "companies"].contains(slot),
                  let input = call.getObject("input"),
                  let path = Bundle.main.url(forResource: "catalog-reader", withExtension: "js", subdirectory: "public"),
                  let script = try? String(contentsOf: path, encoding: .utf8) else {
                call.reject("无法读取官网，请确认目录已加载")
                return
            }
            let url = call.getString("url").flatMap(URL.init(string:))
            if call.getString("url") != nil && url == nil {
                call.reject("无法读取官网，请确认目录已加载")
                return
            }
            if url == nil && self.pages[slot] == nil {
                call.resolve(["result": ["status": "idle"]])
                return
            }
            let page = self.pages[slot] ?? CatalogPage(host: host) { [weak self] in
                self?.pages.removeValue(forKey: slot)
            }
            self.pages[slot] = page
            page.run(call, url: url, script: script, input: input)
        }
    }
}

@MainActor
private final class CatalogPage: NSObject, WKNavigationDelegate, WKUIDelegate {
    private weak var host: UIViewController?
    private let web = WKWebView(frame: .zero)
    private var sheet: UINavigationController?
    private var pending: CAPPluginCall?
    private var body = ""
    private var input: [String: Any] = [:]
    private var timeout: DispatchWorkItem?
    private var navigation: WKNavigation?

    private let discard: () -> Void

    init(host: UIViewController, discard: @escaping () -> Void) {
        self.discard = discard
        self.host = host
        super.init()
        web.navigationDelegate = self
        web.uiDelegate = self
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        park()
    }

    // Keep a real viewport for layout, scrolling and visible-card detection.
    private func park() {
        guard let view = host?.view, let container = view.superview else { return }
        web.frame = view.frame
        web.isUserInteractionEnabled = false
        web.accessibilityElementsHidden = true
        container.insertSubview(web, belowSubview: view)
    }

    func run(_ call: CAPPluginCall, url: URL?, script: String, input: [String: Any]) {
        guard pending == nil else {
            call.reject("正在读取网页，请稍后再试")
            return
        }
        pending = call
        body = script
        self.input = input
        let timer = DispatchWorkItem { [weak self, weak call] in
            guard let self, let call, self.pending === call else { return }
            self.fail("官网加载超时，请在目录窗口查看")
            self.web.stopLoading()
        }
        timeout = timer
        DispatchQueue.main.asyncAfter(deadline: .now() + 55, execute: timer)
        if let url {
            guard official(url) else { return fail() }
            navigation = web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
            if navigation == nil { fail() }
        } else if web.url == nil {
            finish(["status": "idle"])
        } else if web.isLoading {
            finish(["status": "login"])
        } else {
            evaluate()
        }
    }

    private func official(_ url: URL?) -> Bool {
        url?.scheme == "https" && url?.host == "webcatalog.circle.ms" && (url?.port ?? 443) == 443
    }

    private func evaluate() {
        guard let call = pending else { return }
        guard official(web.url) else { return finish(["status": "login"]) }
        let guardOrigin = """
        if (location.origin !== 'https://webcatalog.circle.ms') return {status:'login'};
        """
        web.callAsyncJavaScript(guardOrigin + "\n" + body, arguments: ["input": input], in: nil, in: .page) { [weak self] result in
            guard let self, self.pending === call else { return }
            if case let .success(value) = result, let row = value as? [String: Any] {
                self.finish(row)
            } else if self.sheet != nil && self.web.isLoading {
                self.finish(["status": "login"])
            } else {
                self.fail()
            }
        }
    }

    private func takeCall() -> CAPPluginCall? {
        timeout?.cancel()
        timeout = nil
        navigation = nil
        body = ""
        input = [:]
        defer { pending = nil }
        return pending
    }

    private func fail(_ message: String = "无法读取官网，请确认目录已加载") {
        takeCall()?.reject(message)
    }

    private func finish(_ result: [String: Any]) {
        guard let call = takeCall() else { return }
        let status = result["status"] as? String
        if status == "login", call.getBool("show", false), sheet == nil, let host, host.presentedViewController == nil {
            let content = UIViewController()
            content.title = "Circle.ms"
            content.navigationItem.leftBarButtonItem = UIBarButtonItem(
                barButtonSystemItem: .cancel, target: self, action: #selector(cancel))
            content.view = web
            web.isUserInteractionEnabled = true
            web.accessibilityElementsHidden = false
            let modal = UINavigationController(rootViewController: content)
            modal.isModalInPresentation = true
            modal.modalPresentationStyle = .overFullScreen
            sheet = modal
            host.present(modal, animated: false)
        } else if status == "ready" {
            close()
        }
        call.resolve(["result": result])
    }

    private func close() {
        guard let modal = sheet else { return }
        sheet = nil
        modal.dismiss(animated: false)
        modal.topViewController?.view = nil
        park()
    }

    @objc private func cancel() {
        close()
        finish(["status": "idle"])
        web.stopLoading()
        web.removeFromSuperview()
        discard()
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame, (response.response as? HTTPURLResponse)?.statusCode == 429 {
            finish(["status": "limited"])
            decisionHandler(.cancel)
        } else {
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if let current = self.navigation, navigation === current { evaluate() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        guard let current = self.navigation, navigation === current else { return }
        if (error as NSError).code == NSURLErrorCancelled { finish(["status": "login"]) }
        else { fail() }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard let current = self.navigation, navigation === current else { return }
        if (error as NSError).code == NSURLErrorCancelled { finish(["status": "login"]) }
        else { fail() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        close()
        fail()
        web.removeFromSuperview()
        discard()
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if sheet != nil, navigationAction.targetFrame == nil,
           let scheme = navigationAction.request.url?.scheme?.lowercased(), ["http", "https"].contains(scheme) {
            webView.load(navigationAction.request)
        }
        return nil
    }
}
