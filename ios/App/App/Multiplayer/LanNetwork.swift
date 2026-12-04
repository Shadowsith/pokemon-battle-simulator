import Foundation
import Network

/// Shared constants and parameters of the LAN back end (docs/ios-multiplayer-concept.md).
enum LanNetwork {
    static let serviceType = "_pbsim._tcp"
    static let domain = "local."
    /// The largest chunk read from a socket at once, as on Android.
    static let readChunk = 64 * 1024
    /// `kDNSServiceErr_PolicyDenied`: the user turned off local network access for the app.
    static let policyDenied = -65570

    /// TCP for the listener and every connection: no Nagle delay (small, latency-sensitive
    /// messages), keepalive, Wi-Fi / Ethernet only. Peer-to-peer (AWDL) stays off in phase 3.
    static func tcpParameters() -> NWParameters {
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        tcp.enableKeepalive = true
        let parameters = NWParameters(tls: nil, tcp: tcp)
        applyLanRules(parameters)
        return parameters
    }

    /// Parameters for the Bonjour browser.
    static func browseParameters() -> NWParameters {
        let parameters = NWParameters()
        applyLanRules(parameters)
        return parameters
    }

    static func isPolicyDenied(_ error: NWError) -> Bool {
        if case .dns(let code) = error { return Int(code) == policyDenied }
        return false
    }

    /// A short reason for the JS side and error messages.
    static func describe(_ error: Error) -> String {
        if let nw = error as? NWError {
            if isPolicyDenied(nw) { return "Kein Zugriff auf das lokale Netzwerk" }
            return nw.debugDescription
        }
        return error.localizedDescription
    }

    private static func applyLanRules(_ parameters: NWParameters) {
        parameters.includePeerToPeer = false
        parameters.prohibitedInterfaceTypes = [.cellular]
    }
}
