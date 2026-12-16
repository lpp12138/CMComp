import Foundation

enum Bridge {
    static let local = URL(string: "http://127.0.0.1:4317/")!
    static let event = """
        window.dispatchEvent(new CustomEvent('cmcomp:csv', { detail: csv }));
        """
    static func isLocal(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == local.scheme && url.host == local.host && url.port == local.port
    }
    // Keep account setup and downloads in their existing browser sessions.
    // Creator sites may use a custom domain, so no social host list is needed.
    static func usesSystemBrowser(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        return ["circle.ms", "google.com", "sheets.new", "github.com"].contains {
            host == $0 || host.hasSuffix("." + $0)
        }
    }
    static func decode(_ contents: Data) -> String? {
        let text = String(data: contents, encoding: .utf8)
            ?? String(data: contents, encoding: .shiftJIS)
        guard let text else { return nil }
        return text.hasPrefix("\u{feff}") ? String(text.dropFirst()) : text
    }
}
