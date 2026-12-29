import AppKit
import WebKit

// Execute the actual packaged JavaScript in a detached WKWebView, as the
// background reader does. No account or network is needed for these pages.
@MainActor
enum ReaderTests {
    static func run(_ directory: String) {
        let url = URL(fileURLWithPath: directory)
        let code = try! String(contentsOf: url.appendingPathComponent("catalog-reader.js"), encoding: .utf8)
        let social = try! String(contentsOf: url.appendingPathComponent("social-reader.js"), encoding: .utf8)
        let list = "https://webcatalog.circle.ms/circle/list?day=2&view=web"
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let page = WKWebView(frame: NSRect(x: 0, y: 0, width: 1440, height: 1000), configuration: config)
        page.loadHTMLString("""
          <title>fixture</title>
          <div class="page-content" style="overflow:auto; height:700px">
            <div><div id="p1"></div></div>
            <div id="trigger"></div>
          </div>
          <script>
          const list = document.querySelector(".page-content");
          const trigger = document.getElementById("trigger");
          let count = 0;
          function append(n) {
            for(let i=0;i<n;i++) {
              const card = document.createElement("div");
              card.style.height = "160px";
              card.dataset.webcatalogWcid = String(++count);
              card.innerHTML = '<div class="circle-placement">2日目 東「ア」01a</div>' +
                 '<div class="circle-name">Circle ' + count + '</div>';
              document.getElementById("p1").appendChild(card);
            }
          }
          append(100);
          list.addEventListener("scroll", () => {
            if (list.scrollTop + list.clientHeight >= list.scrollHeight - 1 && count < 203 && trigger.isConnected) {
              trigger.className = "load";
              setTimeout(() => {
                append(count === 100 ? 100 : 3);
                trigger.remove();
              }, 120);
            }
          });
          </script>
          """, baseURL: nil)
        func wait(_ done: () -> Bool) {
            let deadline = Date().addingTimeInterval(15)
            while !done() && Date() < deadline {
                RunLoop.main.run(until: Date().addingTimeInterval(0.03))
            }
            precondition(done(), "The detached WebView stalled")
        }
        wait { page.title == "fixture" && !page.isLoading }
        func read(_ action: String, _ offset: Int, _ known: [String: String] = [:],
                  resumeLimit: Int = 0) -> [String: Any] {
            var result: [String: Any]?
            let input: [String: Any] = ["action": action, "directory": true,
                "directoryUrl": list, "offset": offset, "known": known, "resumeLimit": resumeLimit]
            let body = "const location = new globalThis.URL(input.directoryUrl);\n" + code
            page.callAsyncJavaScript(body, arguments: ["input":input], in:nil, in:.page) { outcome in
                switch outcome {
                case .success(let data): result = data as? [String: Any]
                case .failure(let error): fatalError(String(describing: error as NSError))
                }
            }
            wait { result != nil }
            precondition(result?["status"] as? String == "ready", String(describing: result?["error"]))
            return result!
        }
        let first = read("resume", 0)
        let rows = first["rows"] as! [[String:Any]]
        precondition(rows.count == 100 && rows.last?["name"] as? String == "Circle 100")
        let known = Dictionary(uniqueKeysWithValues: rows.map { ($0["webId"] as! String, $0["revision"] as! String) })
        precondition((read("watch", 0, known)["rows"] as! [Any]).isEmpty)
        let second = read("next", 100)
        precondition(first["more"] as? Bool == true && second["more"] as? Bool == false)
        let stale = read("next", 200)
        precondition(stale["more"] as? Bool == false && (stale["visibleIds"] as! [String]).isEmpty)
        var restored = false
        page.evaluateJavaScript("list.appendChild(trigger); true") { _, error in
            precondition(error == nil)
            restored = true
        }
        wait { restored }
        precondition(read("watch", 100)["more"] as? Bool == true)
        let last = read("next", 200)
        let ids = [first,second,last].flatMap { $0["visibleIds"] as! [String] }
        precondition(ids == (1...203).map { String($0) })
        precondition(last["more"] as? Bool == false)
        // A replaced document at the same URL cannot serve a 5,100-card
        // cursor. Only its two complete batches are candidates for reuse.
        for action in ["watch", "next"] {
            let restart = read(action, 5100, resumeLimit: 5100)
            precondition(restart["restarted"] as? Bool == true && restart["atStart"] as? Bool == true)
            precondition(restart["verifiedIds"] as? [String] == Array(ids.prefix(200)))
            precondition(restart["verifiedMore"] as? Bool == true)
        }
        var filled = false
        page.evaluateJavaScript("append(4997); true") { _, error in
            precondition(error == nil)
            filled = true
        }
        wait { filled }
        let warm = read("resume", 0, resumeLimit: 5100)
        precondition(warm["verifiedIds"] as? [String] == (1...5100).map { String($0) })
        precondition(warm["verifiedMore"] as? Bool == true)
        precondition((warm["rows"] as! [Any]).count == 100)
        let page52 = read("next", 5100)
        precondition(page52["visibleIds"] as? [String] == (5101...5200).map { String($0) })
        precondition(page52["more"] as? Bool == false)
        precondition(read("resume", 0, resumeLimit: 5200)["verifiedMore"] as? Bool == false)
        print("WKWebView warm resume passed: partial DOM restart, 5,100 prefix IDs and page 52")
        var checked = false
        page.callAsyncJavaScript(social, arguments:["input":[:]], in:nil, in:.page) { outcome in
            let value = try! outcome.get() as! [String:Any]
            precondition(value["error"] as? String == "x-login")
            checked = true
        }
        wait { checked }
        let reader = LinkReader()
        let clipboard = NSPasteboard.withUniqueName()
        defer { clipboard.releaseGlobally() }
        let original = URL(string: "https://original.invalid/")!
        clipboard.setString("untouched", forType: .string)
        reader.page.loadSimulatedRequest(URLRequest(url: original), responseHTML: "<title>original</title>")
        reader.copyLink(to: clipboard)
        precondition(clipboard.string(forType: .string) == "untouched")
        wait { reader.page.title == "original" && !reader.page.isLoading }
        func checkVisibleLink(_ expected: URL) {
            precondition(reader.committedURL == expected)
            reader.copyLink(to: clipboard)
            precondition(clipboard.string(forType: .string) == expected.absoluteString)
        }
        checkVisibleLink(original)
        let anchor = URL(string: "https://original.invalid/#anchor")!
        reader.show(anchor)
        checkVisibleLink(original)
        wait { reader.page.url == anchor && !reader.page.isLoading }
        checkVisibleLink(anchor)
        for (script, path) in [("location.hash = 'next'", "#next"),
                               ("history.pushState({}, '', '/second')", "second"),
                               ("history.replaceState({}, '', '/third')", "third"),
                               ("history.back()", "#next")] {
            let expected = URL(string: path, relativeTo: original)!.absoluteURL
            reader.page.evaluateJavaScript(script)
            wait { reader.page.url == expected && !reader.page.isLoading }
            checkVisibleLink(expected)
        }
        // Navigation policy rejects this scheme without making a network request.
        let visible = URL(string: "https://original.invalid/#next")!
        reader.show(URL(string: "blocked://other.invalid/")!)
        checkVisibleLink(visible)
        wait { !reader.page.isLoading }
        checkVisibleLink(visible)
        let failed = URL(string: "https://failed.invalid/target")!
        let failure = URLError(.cannotConnectToHost, userInfo: [NSURLErrorFailingURLErrorKey: failed])
        reader.webView(reader.page, didFailProvisionalNavigation: nil, withError: failure)
        checkVisibleLink(visible)
        precondition(reader.retryURL == failed)
        reader.webView(reader.page, didFailProvisionalNavigation: nil, withError: URLError(.cancelled))
        precondition(reader.retryURL == failed)
        reader.page.loadSimulatedRequest(URLRequest(url: original), responseHTML: "<title>recovered</title>")
        wait { reader.page.title == "recovered" && !reader.page.isLoading }
        checkVisibleLink(original)
        precondition(reader.retryURL == nil)
        print("WKWebView packaged readers passed: 100 + 100 + 3, unchanged cache, social origin, visible links")
    }
}
