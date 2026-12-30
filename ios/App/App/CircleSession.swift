import Capacitor
import UIKit
import WebKit

final class CatalogViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(CircleSession())
        bridge?.registerPluginInstance(CMCompFiles())
    }
}

@objc(CircleSession)
final class CircleSession: CAPPlugin, CAPBridgedPlugin {
    let identifier = "CircleSession"
    let jsName = "CircleSession"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "run", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSocial", returnType: CAPPluginReturnPromise)
    ]

    override func shouldOverrideLoad(_ action: WKNavigationAction) -> NSNumber? {
        guard action.targetFrame?.isMainFrame != false, let url = action.request.url,
              let bridge, let host = bridge.viewController else { return nil }
        let local = bridge.config.localURL
        if url.scheme == local.scheme && url.host == local.host && url.port == local.port { return nil }
        DispatchQueue.main.async {
            guard webLink(url), host.presentedViewController == nil else { return }
            host.present(LinkReader.panel(url), animated: true)
        }
        return true
    }

    @objc func cancel(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let slot = call.getString("slot") ?? "list"
            if ["list", "work", "detail", "artwork"].contains(slot), let id = call.getString("requestId") {
                self.pages[slot]?.interrupt(id)
            }
            call.resolve()
        }
    }

    @objc func openSocial(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let bridge = self.bridge, let caller = bridge.webView?.url,
                  caller.scheme == bridge.config.localURL.scheme,
                  caller.host == bridge.config.localURL.host,
                  caller.port == bridge.config.localURL.port,
                  let host = bridge.viewController,
                  host.presentedViewController == nil,
                  let url = call.getString("url").flatMap(URL.init(string:)),
                  webLink(url) else {
                call.reject("Cannot open link")
                return
            }
            let browser = LinkReader.panel(url)
            host.present(browser, animated: true) { call.resolve() }
        }
    }

    // The scrolling directory remains in place while a second view reads
    // a map region or verifies a favorite. Both use WebKit's default store.
    private var pages: [String: CatalogPage] = [:]
    private var catalogScript: String?

    // The bundled reader is shared by all slots. Cache only successful reads
    // and keep the origin check inside every JavaScript invocation.
    private func readerScript() -> String? {
        if let catalogScript { return catalogScript }
        guard let path = Bundle.main.url(forResource: "catalog-reader", withExtension: "js", subdirectory: "public"),
              let source = try? String(contentsOf: path, encoding: .utf8) else { return nil }
        catalogScript = "if (location.origin !== 'https://webcatalog.circle.ms') return {status:'login'};\n" + source
        return catalogScript
    }

    @objc func run(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let bridge = self.bridge, let caller = bridge.webView?.url,
                  caller.scheme == bridge.config.localURL.scheme,
                  caller.host == bridge.config.localURL.host,
                  caller.port == bridge.config.localURL.port,
                  let host = bridge.viewController,
                  let slot = call.getString("slot"), ["list", "work", "detail", "artwork", "companies", "chat"].contains(slot),
                  let input = call.getObject("input"),
                  let script = self.readerScript() else {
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
            let page = self.pages[slot] ?? CatalogPage(host: host) { [weak session = self] in
                session?.pages.removeValue(forKey: slot)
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
    private var loginLimited = false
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
        // A login redirect can be rate-limited between two JS polls.
        if loginLimited {
            loginLimited = false
            if url == nil { return finish(["status": "limited"]) }
        }
        body = script
        self.input = input
        let timer = DispatchWorkItem { [weak self, weak call] in
            guard let self, let call, self.pending === call else { return }
            self.fail("官网加载超时，请在目录窗口查看")
            self.web.stopLoading()
        }
        timeout = timer
        let seconds = min(120, max(5, input["connectionSeconds"] as? Int ?? 55))
        DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(seconds), execute: timer)
        if let url {
            guard official(url) else { return fail() }
            navigation = web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: max(60, Double(seconds))))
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
        web.callAsyncJavaScript(body, arguments: ["input": input], in: nil, in: .page) { [weak self] result in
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

    func interrupt(_ id: String) {
        guard sheet == nil, pending?.getString("requestId") == id else { return }
        let work = ["work", "detail", "artwork"].contains(pending?.getString("slot") ?? "")
        if work && !["mapCuts", "tiles"].contains(input["action"] as? String ?? "") { return }
        if work || web.isLoading { cancel() }
        else { finish(["status": "idle"]) }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.targetFrame?.isMainFrame == false || webLink(action.request.url) ? .allow : .cancel)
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
            sheet?.topViewController?.navigationItem.prompt = "Circle.ms 已限流，请稍后再试"
            if pending == nil {
                loginLimited = sheet != nil
            } else {
                finish(["status": "limited"])
            }
            decisionHandler(.cancel)
        } else {
            if response.isForMainFrame { sheet?.topViewController?.navigationItem.prompt = nil }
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

private func webLink(_ url: URL?) -> Bool {
    guard let url, let scheme = url.scheme?.lowercased(), url.user == nil, url.host != nil else { return false }
    return scheme == "http" || scheme == "https"
}

@MainActor
private final class LinkReader: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let web = WKWebView(frame: .zero)

    private var historyObservers: [NSKeyValueObservation] = []

    static func panel(_ url: URL) -> UINavigationController {
        let reader = LinkReader()
        reader.loadViewIfNeeded()
        reader.title = url.host
        reader.web.load(URLRequest(url: url))
        return UINavigationController(rootViewController: reader)
    }

    override func loadView() {
        view = web
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        navigationItem.leftBarButtonItem = UIBarButtonItem(barButtonSystemItem: .close, target: self, action: #selector(close))
        let forward = UIBarButtonItem(image: UIImage(systemName: "chevron.right"), style: .plain, target: web, action: #selector(WKWebView.goForward))
        let back = UIBarButtonItem(image: UIImage(systemName: "chevron.left"), style: .plain, target: web, action: #selector(WKWebView.goBack))
        navigationItem.rightBarButtonItems = [
            UIBarButtonItem(barButtonSystemItem: .refresh, target: web, action: #selector(WKWebView.reload)),
            forward, back
        ]
        historyObservers = [
            web.observe(\.canGoBack, options: [.initial, .new]) { [weak back] web, _ in
                back?.isEnabled = web.canGoBack
            },
            web.observe(\.canGoForward, options: [.initial, .new]) { [weak forward] web, _ in
                forward?.isEnabled = web.canGoForward
            }
        ]
    }

    @objc private func close() { dismiss(animated: true) }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        title = webView.url?.host
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.targetFrame?.isMainFrame == false || webLink(action.request.url) ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.targetFrame == nil, webLink(action.request.url) { webView.load(action.request) }
        return nil
    }
}

// Every file is staged under a private UUID. No path is accepted from JavaScript.
private final class ExportFile {
    static let types = [
        "pdf": "application/pdf", "png": "image/png", "zip": "application/zip",
        "html": "text/html", "csv": "text/csv"
    ]
    static let chunkSize = 256 * 1024
    let id = UUID().uuidString
    let url: URL
    private let directory: URL
    private let size: Int
    private var offset = 0
    private var handle: FileHandle?

    static func accepts(_ name: String, type: String) -> Bool {
        name.range(of: #"\A[A-Za-z0-9][A-Za-z0-9._-]{0,126}\z"#, options: .regularExpression) != nil &&
        !name.contains("..") && types[(name as NSString).pathExtension] == type
    }

    init(name: String, size: Int) throws {
        self.size = size
        let files = FileManager.default
        directory = files.temporaryDirectory.appendingPathComponent("CMComp-export-" + id, isDirectory: true)
        url = directory.appendingPathComponent(name)
        try files.createDirectory(at: directory, withIntermediateDirectories: false)
        do {
            try Data().write(to: url, options: [.completeFileProtection])
            handle = try FileHandle(forWritingTo: url)
        } catch {
            try? files.removeItem(at: directory)
            throw error
        }
    }

    func append(_ data: Data, at position: Int) throws {
        guard let handle, position == offset, !data.isEmpty, data.count <= size - offset else {
            throw CocoaError(.fileWriteUnknown)
        }
        try handle.write(contentsOf: data)
        offset += data.count
    }

    func seal() throws {
        guard let handle, offset == size, try handle.seekToEnd() == UInt64(size) else {
            throw CocoaError(.fileWriteUnknown)
        }
        try handle.close()
        self.handle = nil
    }

    deinit {
        try? handle?.close()
        try? FileManager.default.removeItem(at: directory)
    }
}

@objc(CMCompFiles)
final class CMCompFiles: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
    let identifier = "CMCompFiles"
    let jsName = "CMCompFiles"
    let pluginMethods: [CAPPluginMethod] = ["save", "beginExport", "appendExport", "finishExport", "discardExport"]
        .map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private let io = DispatchQueue(label: "io.github.cmcomp.export")
    // Only accessed on io. Once sealed, ownership passes to pending on the main queue.
    private var upload: ExportFile?
    private var pending: (panel: UIViewController, call: CAPPluginCall, file: ExportFile)?

    override func load() {
        io.async {
            // Remove files left by a process termination with a picker open.
            let files = FileManager.default
            let entries = try? files.contentsOfDirectory(at: files.temporaryDirectory, includingPropertiesForKeys: nil)
            for url in entries ?? [] where url.lastPathComponent.hasPrefix("CMComp-export-") {
                try? files.removeItem(at: url)
            }
        }
    }

    // Capacitor resets listeners with a nil call when a WebView reloads or
    // its content process terminates. The old page can no longer discard.
    override func removeAllListeners(_ call: CAPPluginCall?) {
        if let call {
            super.removeAllListeners(call)
        } else {
            eventListeners?.removeAllObjects()
            io.async { self.upload = nil }
        }
    }

    @MainActor private var localHost: UIViewController? {
        guard let bridge, let caller = bridge.webView?.url,
              caller.scheme == bridge.config.localURL.scheme,
              caller.host == bridge.config.localURL.host,
              caller.port == bridge.config.localURL.port else { return nil }
        return bridge.viewController
    }

    private func performLocal(_ call: CAPPluginCall, operation: @escaping () throws -> Void) {
        DispatchQueue.main.async {
            guard self.localHost != nil, self.pending == nil else {
                call.reject("Cannot export from this page or while a picker is open")
                return
            }
            self.io.async {
                do { try operation() }
                catch {
                    if self.upload?.id == call.getString("id") { self.upload = nil }
                    call.reject("Cannot write export file")
                }
            }
        }
    }

    @objc func save(_ call: CAPPluginCall) {
        performLocal(call) {
            guard self.upload == nil, let name = call.getString("name"),
                  name.range(of: #"\ACMComp-personal-[0-9]{4}-[0-9]{2}-[0-9]{2}\.json\z"#,
                             options: .regularExpression) != nil,
                  call.getString("mimeType") == "application/json", let text = call.getString("text") else {
                call.reject("Cannot export backup")
                return
            }
            let data = Data(text.utf8)
            let file = try ExportFile(name: name, size: data.count)
            try file.append(data, at: 0)
            try file.seal()
            DispatchQueue.main.async { self.present(file, call: call, share: false) }
        }
    }

    @objc func beginExport(_ call: CAPPluginCall) {
        performLocal(call) {
            guard self.upload == nil, let name = call.getString("name"),
                  ExportFile.accepts(name, type: call.getString("mimeType") ?? ""),
                  let size = call.getInt("size"), (1...Int(Int32.max)).contains(size) else {
                call.reject("Invalid or busy export")
                return
            }
            let file = try ExportFile(name: name, size: size)
            self.upload = file
            call.resolve(["id": file.id])
        }
    }

    @objc func appendExport(_ call: CAPPluginCall) {
        performLocal(call) {
            guard let file = self.upload, file.id == call.getString("id"),
                  let offset = call.getInt("offset"), let encoded = call.getString("base64"),
                  encoded.utf8.count <= ((ExportFile.chunkSize + 2) / 3) * 4,
                  let data = Data(base64Encoded: encoded), data.count <= ExportFile.chunkSize else {
                call.reject("Invalid export chunk")
                return
            }
            try file.append(data, at: offset)
            call.resolve()
        }
    }

    @objc func discardExport(_ call: CAPPluginCall) {
        performLocal(call) {
            if self.upload?.id == call.getString("id") { self.upload = nil }
            call.resolve()
        }
    }

    @objc func finishExport(_ call: CAPPluginCall) {
        performLocal(call) {
            guard let file = self.upload, file.id == call.getString("id"),
                  let action = call.getString("action"), ["save", "share"].contains(action) else {
                call.reject("Invalid export request")
                return
            }
            self.upload = nil
            try file.seal()
            DispatchQueue.main.async { self.present(file, call: call, share: action == "share") }
        }
    }

    @MainActor private func present(_ file: ExportFile, call: CAPPluginCall, share: Bool) {
        guard pending == nil, let host = localHost, host.viewIfLoaded?.window != nil,
              host.presentedViewController == nil else {
            call.reject("Cannot present document panel")
            return
        }
        let panel: UIViewController
        if share {
            let sheet = UIActivityViewController(activityItems: [file.url], applicationActivities: nil)
            setCenteredPopover(sheet)
            sheet.completionWithItemsHandler = { [weak self, weak sheet] _, completed, _, error in
                DispatchQueue.main.async {
                    guard let sheet else { return }
                    self?.finish(sheet, status: error == nil ? (completed ? "shared" : "cancelled") : nil)
                }
            }
            panel = sheet
        } else {
            let picker = UIDocumentPickerViewController(forExporting: [file.url], asCopy: true)
            picker.delegate = self
            panel = picker
        }
        pending = (panel, call, file)
        // UIKit may defer establishing the presenting controller until the
        // transition starts. Keep the source alive through the delegate callback.
        host.present(panel, animated: true)
        if !share { panel.presentationController?.delegate = self }
    }

    @MainActor private func finish(_ panel: UIViewController, status: String?) {
        guard let export = pending, panel === export.panel else { return }
        pending = nil
        if let status {
            export.call.resolve(["status": status])
        } else {
            export.call.reject("File export failed")
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        finish(controller, status: urls.isEmpty ? nil : "saved")
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finish(controller, status: "cancelled")
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        finish(presentationController.presentedViewController, status: "cancelled")
    }
}
