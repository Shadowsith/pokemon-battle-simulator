import Foundation

/// A host found by Bonjour, in the shape of the JS `LanService`.
struct LanFoundService {
    let serviceName: String
    /// An address, or a Bonjour endpoint token (`LanEndpoints.token`), passed back to `connect` unchanged.
    let host: String
    let port: Int
    let txt: [String: String]
}

/// What the LAN classes report back to the plugin; the counterpart of Android's `LanEvents`.
/// Every call arrives on the LAN queue.
protocol LanEvents: AnyObject {
    /// A raw chunk of a peer's TCP stream (framing lives in JS).
    func onData(peer: String, data: Data)
    func onPeer(peer: String, connected: Bool)
    func onServiceFound(_ service: LanFoundService)
    func onServiceLost(serviceName: String)
    /// Local network access: `ready`, `denied` or `failed` (with a reason).
    func onDiscoveryState(_ state: String, reason: String?)
}

/// A rejection with the German message the other back ends use.
struct LanError: Error {
    let message: String
}
