import Foundation
import Network

/// `NWBrowser` doesn't resolve services to addresses, and Apple advises resolving
/// only at connect time. So on iOS a found host's `host` is a token naming the
/// Bonjour service (`bonjour:<serviceName>`, port 0); `LanTransport` hands it back
/// to `connect` unchanged, which lets `NWConnection` resolve it on the right
/// interface. Plain addresses (`host` + `port`) work too.
enum LanEndpoints {
    static let prefix = "bonjour:"

    static func token(serviceName: String) -> String {
        prefix + serviceName
    }

    /// The endpoint for a `connect` call, or nil if host / port are unusable.
    static func endpoint(host: String, port: Int) -> NWEndpoint? {
        if host.hasPrefix(prefix) {
            let name = String(host.dropFirst(prefix.count))
            if name.isEmpty { return nil }
            return .service(name: name, type: LanNetwork.serviceType, domain: LanNetwork.domain, interface: nil)
        }
        guard !host.isEmpty, (1...65535).contains(port), let nwPort = NWEndpoint.Port(rawValue: UInt16(port)) else {
            return nil
        }
        return .hostPort(host: NWEndpoint.Host(host), port: nwPort)
    }
}
