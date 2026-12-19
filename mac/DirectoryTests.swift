import AppKit
import WebKit

// Exercise the built React frontend, real IndexedDB, and native message
// transport without opening an account or touching the user's data store.
@MainActor
final class DirectoryTests: NSObject, WKScriptMessageHandlerWithReply {
    private let store: WKWebsiteDataStore
    init(store: WKWebsiteDataStore) {
        self.store = store
        super.init()
    }

    // Use an isolated persistent store for two successive test processes.
    // The second one has no in-memory state or live server replies.
    @available(macOS 14.0, *)
    static func coldLaunch() throws {
        let identifier = UUID()
        for phase in ["warm", "cold"] {
            let child = Process()
            child.executableURL = Bundle.main.executableURL
            child.arguments = ["--directory-phase", phase, identifier.uuidString]
            try child.run()
            child.waitUntilExit()
            if child.terminationStatus != 0 {
                removeTestStore(identifier)
                fatalError("Directory process failed: " + phase)
            }
        }
        removeTestStore(identifier)
        print("WKWebView process restart passed: persistent cache, 203 IDs in order")
    }

    @available(macOS 14.0, *)
    private static func removeTestStore(_ identifier: UUID) {
        var removed = false
        WKWebsiteDataStore.remove(forIdentifier: identifier) { error in
            precondition(error == nil, String(describing: error))
            removed = true
        }
        let deadline = Date().addingTimeInterval(10)
        while !removed && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
        precondition(removed)
    }

    private var offline = false
    private var offsets: [Int] = []
    private var held: ((Any?, String?) -> Void)?
    private let list = "https://webcatalog.circle.ms/circle/list"
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let request = message.body as? [String:Any],
              let input = request["input"] as? [String:Any],
              request["slot"] as? String == "list" else {
            replyHandler(["status":"idle", "rows":[]],nil)
            return
        }
        precondition(input["directory"] as? Bool == true)
        let offset = input["offset"] as? Int ?? 0
        if offline {
            precondition(input["action"] as? String == "resume")
            held = replyHandler
            return
        }
        if input["action"] as? String != "watch" { offsets.append(offset) }
        let ids = ((offset + 1)...min(203, offset + 100)).map { String($0) }
        let rows: [[String:Any]] = ids.map { id in
            let i = Int(id)!
            return ["name":"WK " + id, "webId":id, "day":1, "favoriteColor":i == 190 ? 1 : 0,
                    "space":"ア" + String(format:"%02d", ((i - 1) / 2) % 90 + 1) + (i % 2 == 0 ? "b" : "a")]
        }
        replyHandler(["url":list, "rows":rows, "status":"ready", "atStart":offset == 0,
                      "visibleIds":ids, "more":offset < 200, "pageSize":100],nil)
    }

    func run(phases: [Bool] = [false, true]) {
        for cold in phases {
            offline = cold
            let config = WKWebViewConfiguration()
            config.websiteDataStore = store
            config.applicationNameForUserAgent = "CMCompMac/test"
            config.userContentController.addScriptMessageHandler(self, contentWorld:.page, name:"cmcompSession")
            config.userContentController.addUserScript(WKUserScript(source: "window.cmcompNativeLinks=true",
                injectionTime:.atDocumentStart, forMainFrameOnly:true))
            let page = WKWebView(frame:NSRect(x:0,y:0,width:1200,height:800),configuration:config)
            page.load(URLRequest(url:Bridge.local))
            func evaluate(_ expression:String) -> Bool {
                var complete = false, success = false
                page.evaluateJavaScript(expression) { value,_ in
                    success = value as? Bool ?? false
                    complete = true
                }
                let deadline = Date().addingTimeInterval(2)
                while !complete && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.02)) }
                return success
            }
            func until(_ expression:String) {
                let deadline = Date().addingTimeInterval(14)
                while !evaluate(expression) {
                    if Date() > deadline {
                        page.evaluateJavaScript("document.body.innerText.slice(0,300)") { value,_ in
                            print(value ?? "no content")
                        }
                        RunLoop.main.run(until: Date().addingTimeInterval(0.2))
                        fatalError("WK directory timeout: " + expression)
                    }
                    RunLoop.main.run(until: Date().addingTimeInterval(0.1))
                }
            }
            until("!!document.querySelector('.bar nav button:nth-child(2)')")
            until("(()=>{const b=document.querySelectorAll('.bar nav button')[1]; if(!b)return false;b.click();return true})()")
            for n in [100,200,203] {
                until("document.querySelectorAll('[data-web-id]').length === \(n)")
                precondition(evaluate("Array.from(document.querySelectorAll('[data-web-id]')).every((b,i)=>b.dataset.webId===String(i+1))"))
                if n < 203 {
                    until("(()=>{let b=document.querySelector('.wc-end button:enabled');if(!b)return false;b.click();return true})()")
                }
            }
            until("JSON.parse(localStorage['cmcomp.directoryOrders'])[0].ends.join(',')==='100,200,203'")
            if cold {
                let deadline = Date().addingTimeInterval(2)
                while held == nil && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.1)) }
                precondition(held != nil)
                held?(["status":"idle", "rows":[]],nil)
                held = nil
            }
            page.configuration.userContentController.removeScriptMessageHandler(forName:"cmcompSession",contentWorld:.page)
            page.stopLoading()
        }
        precondition(offsets == (phases.contains(false) ? [0,100,200] : []), String(describing:offsets))
        print("WKWebView frontend passed", phases.map { $0 ? "offline" : "live fixture" })
    }
}
