import AppKit
import WebKit
import UniformTypeIdentifiers

@MainActor
final class Companion: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate,
    WKDownloadDelegate {
    private var window: NSWindow!
    private let local: WKWebView = {
        let config = WKWebViewConfiguration()
        config.applicationNameForUserAgent = "CMCompMac/1"
        config.userContentController.addScriptMessageHandler(Session(), contentWorld: .page, name: "cmcompSession")
        return WKWebView(frame: .zero, configuration: config)
    }()
    private var pending: String?
    private var localFailureTitle: String?
    func applicationDidFinishLaunching(_ notification: Notification) {
        menus()
        PageMetrics.install(local, slot: "main")
        if Diagnostics.enabled {
            let hook = """
            window.cmcompCount = (key, detail = 1) =>
              window.dispatchEvent(new CustomEvent("cmcomp:" + key, {detail}));
            """
            local.configuration.userContentController.addUserScript(WKUserScript(
                source: hook, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        let frame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1400, height: 900)
        let rect = NSRect(x: 0, y: 0, width: min(1540, frame.width - 40), height: min(990, frame.height - 64))
        window = NSWindow(contentRect: rect, styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        window.title = "CMComp"
        window.minSize = NSSize(width: 380, height: 580)
        window.isReleasedWhenClosed = false
        window.center()

        local.configuration.userContentController.addUserScript(WKUserScript(
            source: "Object.defineProperty(window, 'cmcompNativeLinks', {value:true});Object.defineProperty(window, 'cmcompDetailReader', {value:true});Object.defineProperty(window, 'cmcompDetailSlot', {value:true});Object.defineProperty(window, 'cmcompProfileLinks', {value:true})", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // The local web server and the installed app can be updated separately.
        if let tag = Bundle.main.object(forInfoDictionaryKey: "CMCompReleaseTag") as? String,
           tag.range(of: #"^release-[1-9][0-9]*$"#, options: .regularExpression) != nil {
            local.configuration.userContentController.addUserScript(WKUserScript(
                source: "Object.defineProperty(window, 'cmcompReleaseTag', {value:'\(tag)'})",
                injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        local.navigationDelegate = self
        local.uiDelegate = self
        window.contentView = workspace
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        reloadLocal()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    private func menus() {
        let menu = NSMenu()
        let app = NSMenu()
        menu.addItem(withTitle: "", action: nil, keyEquivalent: "").submenu = app
        app.addItem(withTitle: "退出 CMComp", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = NSMenu(title: "文件")
        menu.addItem(withTitle: "", action: nil, keyEquivalent: "").submenu = file
        for (title, action, key) in [("导入收藏 CSV…", #selector(openCSV), "o"),
            ("重新载入", #selector(reloadLocal), "r")] {
            file.addItem(withTitle: title, action: action, keyEquivalent: key).target = self
        }
        let edit = NSMenu(title: "编辑")
        menu.addItem(withTitle: "", action: nil, keyEquivalent: "").submenu = edit
        for (title, action, key) in [("撤销", "undo:", "z"), ("重做", "redo:", "Z"),
            ("剪切", "cut:", "x"), ("复制", "copy:", "c"), ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")] {
            edit.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
        }
        let windows = NSMenu(title: "窗口")
        menu.addItem(withTitle: "", action: nil, keyEquivalent: "").submenu = windows
        windows.addItem(withTitle: "关闭", action: #selector(closeView), keyEquivalent: "w")
        windows.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        NSApp.mainMenu = menu
        NSApp.windowsMenu = windows
    }

    private func status(_ msg: String) {
        window.title = "CMComp · " + msg
    }

    private lazy var workspace = Workspace(local: local)
    private func openLink(_ url: URL) {
        workspace.presentReader().show(url)
    }

    @objc private func closeView() {
        if workspace.reader != nil { workspace.closeReader() }
        else { window.performClose(nil) }
    }
    @objc private func reloadLocal() {
        if localFailureTitle == nil, let reader = workspace.reader { reader.reloadPage(); return }
        local.load(URLRequest(url: Bridge.local))
    }
    @objc private func openCSV() {
        let panel = NSOpenPanel()
        // Spreadsheet apps can register their own UTI for .csv files.
        panel.allowedContentTypes = [UTType(filenameExtension: "csv") ?? .commaSeparatedText, .commaSeparatedText]
        panel.allowsOtherFileTypes = true
        panel.beginSheetModal(for: window) { result in
            if result == .OK, let file = panel.url { self.readCSV(file) }
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        Diagnostics.record("loaded", "main")
        if let title = localFailureTitle, window.title == title { window.title = "CMComp" }
        localFailureTitle = nil
        if let csv = pending { deliver(csv) }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        Diagnostics.record("terminated", "main")
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        handleLocalFailure(error)
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        handleLocalFailure(error)
    }
    private func handleLocalFailure(_ error: Error) {
        Diagnostics.record("navigationFailed", "main", ["code": (error as NSError).code])
        guard (error as NSError).code != NSURLErrorCancelled else { return }
        status("请启动本地服务后按 ⌘R 重试")
        localFailureTitle = window.title
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.targetFrame?.isMainFrame == true, let url = action.request.url, !Bridge.isLocal(url),
           !(url.scheme == "blob" && action.shouldPerformDownload) {
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated && ["https","http"].contains(url.scheme) { openLink(url) }
            return
        }
        decisionHandler(action.shouldPerformDownload ? .download : .allow)
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        if url.scheme == "blob" {
            local.startDownload(using: action.request) { $0.delegate = self }
        } else if Bridge.isLocal(url) { local.load(action.request) }
        else if action.navigationType == .linkActivated && ["https","http"].contains(url.scheme) { openLink(url) }
        return nil
    }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.begin { result in completionHandler(result == .OK ? panel.url : nil) }
    }
    private func readCSV(_ file: URL) {
        guard let bytes = try? Data(contentsOf: file), let csv = Bridge.decode(bytes) else {
            status("无法读取 CSV，请重新从官方收藏导出。")
            return
        }
        deliver(csv)
    }
    private func deliver(_ csv: String) {
        pending = csv
        guard Bridge.isLocal(local.url), !local.isLoading else {
            status("本地服务启动后请按 ⌘R 接收收藏。")
            return
        }
        local.callAsyncJavaScript(Bridge.event, arguments: ["csv":csv], in: nil, in: .page) { result in
            switch result {
            case .success:
                if self.pending == csv { self.pending = nil }
                self.status("个人清单")
            case .failure(let error):
                self.status("请点「重载本地」再试 · " + error.localizedDescription)
            }
        }
    }
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.begin { result in completionHandler(result == .OK ? panel.urls : nil) }
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "确认")
        alert.addButton(withTitle: "取消")
        completionHandler(alert.runModal() == .alertFirstButtonReturn)
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.runModal()
        completionHandler()
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let companion = Companion()
    app.delegate = companion
    app.setActivationPolicy(.regular)
    withExtendedLifetime(companion) { app.run() }
}
