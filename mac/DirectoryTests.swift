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
    private var firstCutReads = 0
    private var offsets: [Int] = []
    private var held: ((Any?, String?) -> Void)?
    private let list = "https://webcatalog.circle.ms/circle/list"
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let request = message.body as? [String:Any],
              let input = request["input"] as? [String:Any] else {
            replyHandler(["status":"idle", "rows":[]],nil)
            return
        }
        if !offline, request["slot"] as? String == "work",
           let target = input["target"] as? [String:Any],
           let spaces = target["spaces"] as? [String], spaces.contains("ア01") {
            // No cuts arrive through the list. Force a transient empty result
            // before returning an image over the real WK message channel.
            firstCutReads += 1
            let pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
            let row: [String:Any] = ["webId":"1", "name":"WK 1", "day":1, "space":"ア01a", "images":[pixel]]
            replyHandler(["status":"ready", "rows":firstCutReads == 1 ? [] : [row]],nil)
            return
        }
        guard request["slot"] as? String == "list" else {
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
            // Detached WKWebViews report a hidden document. Simulate a reader
            // in the foreground without displaying a window over the user.
            config.userContentController.addUserScript(WKUserScript(source: """
                window.cmcompNativeLinks=true;
                window.cmcompMacBridgeVersion=2;
                Object.defineProperty(document, "hidden", {value:false, configurable:true});
                """,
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
            // The second process starts with no live reply. The same visible
            // card must return from disk without fetching intermediate pages.
            if cold {
                until("""
                (() => {
                  const saved = JSON.parse(localStorage['cmcomp.directory.positions'])[0];
                  const card = document.querySelector('[data-web-id="' + saved.webId + '"]');
                  return Number(saved.webId) > 100 && !!card &&
                    Math.abs(card.getBoundingClientRect().top - saved.offset) < 3;
                })()
                """)
            }
            for n in (cold ? [200] : [100,200]) {
                until("document.querySelectorAll('[data-web-id]').length === \(n)")
                if n == 100 {
                    until("document.querySelector('[data-web-id=\"1\"] .cg-images img')?.naturalWidth === 1")
                    precondition(firstCutReads == 2)
                }
                precondition(evaluate("Array.from(document.querySelectorAll('[data-web-id]')).every((b,i)=>b.dataset.webId===String(i+1))"))
                until("(()=>{let b=document.querySelector('.wc-end button:enabled');if(!b)return false;b.click();return true})()")
            }
            // The last screen switches to windowed rendering. Verify the full
            // order on disk and visit every mounted slice with an overlap.
            until("""
            (() => {
              const order = JSON.parse(localStorage['cmcomp.directoryOrders'])[0];
              return order.ends.join(',') === '100,200,203' &&
                order.ids.length === 203 && order.ids.every((id,i) => id === String(i+1)) &&
                JSON.parse(sessionStorage['cmcomp.lastScreen']).through === 203;
            })()
            """)
            precondition(evaluate("window.scrollTo(0,0); window.lastChecked = 0; true"))
            if cold {
                until("document.querySelector('[data-web-id=\"1\"] .cg-images img')?.naturalWidth === 1")
            }
            until("""
            (() => {
              const cards = Array.from(document.querySelectorAll('.directory .cg-booth[data-web-id]'));
              if (!cards.length || cards.length >= 203) return false;
              const first = Number(cards[0].dataset.webId);
              if (first > window.lastChecked + 1 ||
                  !cards.every((card,i) => card.dataset.webId === String(first+i))) return false;
              const anchor = cards.find(card => card.dataset.webId === '150');
              if (anchor) window.anchorTop = scrollY + anchor.getBoundingClientRect().top;
              const last = cards.at(-1);
              window.lastChecked = Number(last.dataset.webId);
              if (window.lastChecked === 203) return Number.isFinite(window.anchorTop);
              // Move by one viewport regardless of the directional preload
              // margin. The last mounted card can be several screens away.
              window.scrollBy({top:innerHeight * 0.85,behavior:'instant'});
              return false;
            })()
            """)
            if !cold {
                precondition(evaluate("window.scrollTo(0, window.anchorTop - 30); true"))
                until("""
                (() => {
                  const card = document.querySelector('[data-web-id="150"]');
                  if (!card) return false;
                  window.scrollBy(0,card.getBoundingClientRect().top - 30);
                  return true;
                })()
                """)
                // The sweep may already have saved a position near the end.
                // Wait for the new anchor to be persisted before restarting.
                until("""
                (() => {
                  const saved = JSON.parse(localStorage['cmcomp.directory.positions'] || '[]')[0];
                  const card = document.querySelector('[data-web-id="' + saved?.webId + '"]');
                  return Number(saved?.webId) > 100 && Number(saved.webId) < 180 &&
                    !!card && Math.abs(card.getBoundingClientRect().top - saved.offset) < 3;
                })()
                """)
            }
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
