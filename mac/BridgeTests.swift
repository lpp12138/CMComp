import AppKit
import WebKit

// Run with mac/test.sh. No network requests, account, app session or local database needed.
@main
struct BridgeTests {
    @MainActor static func main() {
        precondition(Bridge.isLocal(Bridge.local.appending(path: "teams")))
        precondition(!Bridge.isLocal(URL(string: "http://127.0.0.1:4321/")))
        for address in ["https://webcatalog.circle.ms/", "https://github.com", "https://x.com/", "about:blank"] {
            precondition(Bridge.allowedNavigation(URL(string: address)))
        }
        for address in ["file:///tmp", "mailto:test@example.com", "x-callback-url://open"] {
            precondition(!Bridge.allowedNavigation(URL(string: address)))
        }
        precondition(Session.target(slot: "list", input: [:], address: "https://webcatalog.circle.ms/circle/list?day=2") != nil)
        precondition(Session.target(slot: "list", input: [:], address: "https://example.org/circle/list") == nil)
        precondition(Session.target(slot: "profile", input: ["handle": "../"], address: nil) == nil)
        let data = "Header,ComicMarketCD-ROMCatalog,ComicMarket109,UTF-8,Web 1.109.1\r\nCircle,1,東,甲\r\n"
        precondition(Bridge.decode(Data(("\u{feff}" + data).utf8)) == data)
        precondition(Bridge.decode(data.data(using: .shiftJIS)!) == data)
        if #available(macOS 14.0, *), CommandLine.arguments.contains("--directory-phase") {
            NSApplication.shared.setActivationPolicy(.prohibited)
            let id = UUID(uuidString: CommandLine.arguments[3])!
            DirectoryTests(store: WKWebsiteDataStore(forIdentifier: id))
                .run(phases: [CommandLine.arguments[2] == "cold"])
            return
        }
        if CommandLine.arguments.contains("--window") {
            NSApplication.shared.setActivationPolicy(.prohibited)
            ReaderTests.run(CommandLine.arguments.last!)
            if CommandLine.arguments.contains("--directory") {
                if #available(macOS 14.0, *) { try! DirectoryTests.coldLaunch() }
                else { DirectoryTests(store: .nonPersistent()).run() }
            }
            let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1240, height: 620),
                                  styleMask: [.titled, .resizable], backing: .buffered, defer: false)
            let workspace = Workspace(local: WKWebView())
            window.contentView = workspace
            let panel = workspace.presentReader()
            workspace.layoutSubtreeIfNeeded()
            precondition(workspace.local.frame.width >= 460 && panel.page.frame.width >= 360)
            precondition(workspace.presentReader() === panel)
            workspace.setPosition(640, ofDividerAt: 0)
            workspace.layoutSubtreeIfNeeded()
            precondition(abs(workspace.local.frame.width - 640) <= 1)
            precondition(panel.page.frame.width > 580)
            window.setContentSize(NSSize(width: 444, height: 620))
            workspace.layoutSubtreeIfNeeded()
            precondition(panel.page.frame.height > 500 && panel.page.frame.width > 410)
            panel.page.loadHTMLString("<html><title>Preview</title></html>", baseURL: nil)
            let end = Date().addingTimeInterval(10)
            while panel.page.title != "Preview" && Date() < end {
                RunLoop.main.run(until: Date().addingTimeInterval(0.1))
            }
            precondition(panel.page.title == "Preview")
            window.setContentSize(NSSize(width: 1240, height: 620))
            workspace.layoutSubtreeIfNeeded()
            precondition(workspace.local.frame.width > 460 && panel.page.title == "Preview")
            panel.close()
            precondition(workspace.reader == nil && workspace.local.frame == workspace.bounds)
            let reopened = workspace.presentReader()
            precondition(reopened !== panel && reopened.frame.width >= 360)
            workspace.closeReader()
        }
        print("CMComp desktop bridge checks passed")
    }
}
