import Foundation

// Run with mac/test.sh. No network requests, account, app session or local database needed.
@main
struct BridgeTests {
    static func main() {
        precondition(Bridge.isLocal(Bridge.local.appending(path: "teams")))
        precondition(!Bridge.isLocal(URL(string: "http://127.0.0.1:4321/")))
        let data = "Header,ComicMarketCD-ROMCatalog,ComicMarket109,UTF-8,Web 1.109.1\r\nCircle,1,東,甲\r\n"
        precondition(Bridge.decode(Data(("\u{feff}" + data).utf8)) == data)
        precondition(Bridge.decode(data.data(using: .shiftJIS)!) == data)
        print("CMComp desktop bridge checks passed")
    }
}
