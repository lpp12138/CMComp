import AppKit
import WebKit

// Run with mac/test.sh. No network requests, account, app session or local database needed.
@main
struct BridgeTests {
    @MainActor static func main() {
        precondition(Bridge.isLocal(Bridge.local.appending(path: "teams")))
        precondition(!Bridge.isLocal(URL(string: "http://127.0.0.1:4321/")))
        for host in ["webcatalog.circle.ms", "accounts.google.com", "sheets.new", "github.com"] {
            precondition(Bridge.usesSystemBrowser(URL(string: "https://" + host)!))
        }
        for host in ["x.com", "www.pixiv.net", "example.booth.pm", "artist.example"] {
            precondition(!Bridge.usesSystemBrowser(URL(string: "https://" + host)!))
        }
        let data = "Header,ComicMarketCD-ROMCatalog,ComicMarket109,UTF-8,Web 1.109.1\r\nCircle,1,東,甲\r\n"
        precondition(Bridge.decode(Data(("\u{feff}" + data).utf8)) == data)
        precondition(Bridge.decode(data.data(using: .shiftJIS)!) == data)
        if CommandLine.arguments.contains("--window") {
            NSApplication.shared.setActivationPolicy(.prohibited)
            let window = LinkWindow()
            var closed = false
            window.onClose = { closed = true }
            window.setContentSize(NSSize(width: 444, height: 620))
            window.contentView?.layoutSubtreeIfNeeded()
            precondition(window.page.frame.height > 500 && window.page.frame.width > 410)
            window.page.loadHTMLString("<html><title>Preview</title></html>", baseURL: nil)
            let end = Date().addingTimeInterval(10)
            while window.page.title != "Preview" && Date() < end {
                RunLoop.main.run(until: Date().addingTimeInterval(0.1))
            }
            precondition(window.page.title == "Preview")
            window.close()
            precondition(closed)
        }
        print("CMComp desktop bridge checks passed")
    }
}
