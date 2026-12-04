import Foundation
import Network

/// The LAN back end without the Capacitor bridge: hosting, discovery and the guest's
/// connection, the state Android keeps in its plugin class. Every public method hops
/// onto one serial queue, which every listener, browser and connection also runs on,
/// so no locks are needed. Completions are called on that queue.
final class LanService {
    static let hostPeer = "host"
    static let connectTimeout: TimeInterval = 5

    let queue = DispatchQueue(label: "pbsim.lan")

    private weak var events: LanEvents?
    private var host: LanHost?
    private var discovery: LanDiscovery?
    private var client: LanPeer?
    private var attempt: ConnectAttempt?

    /// One running `connect` call.
    private final class ConnectAttempt {
        let peer: LanPeer
        let completion: (Result<String, LanError>) -> Void
        var timeout: DispatchWorkItem?

        init(peer: LanPeer, completion: @escaping (Result<String, LanError>) -> Void) {
            self.peer = peer
            self.completion = completion
        }
    }

    init(events: LanEvents) {
        self.events = events
    }

    /// Host: open a TCP server on a free port and publish it as `_pbsim._tcp`.
    /// A second call replaces the running server.
    func advertise(serviceName: String, txt: [String: String], completion: @escaping (Result<Int, LanError>) -> Void) {
        queue.async {
            self.stopHosting()
            let server = LanHost(serviceName: serviceName, txt: txt, queue: self.queue, events: self.events)
            self.host = server
            server.start { [weak self] result in
                switch result {
                case .success(let port):
                    completion(.success(port))
                case .failure(let error):
                    if self?.host === server { self?.host = nil }
                    completion(.failure(LanError(message: "Server konnte nicht gestartet werden: \(error.message)")))
                }
            }
        }
    }

    func startDiscovery() {
        queue.async {
            if self.discovery == nil { self.discovery = LanDiscovery(queue: self.queue, events: self.events) }
            self.discovery?.start()
        }
    }

    func stopDiscovery() {
        queue.async { self.discovery?.stop() }
    }

    /// Guest: connect to a found host (address or Bonjour token). Reports the peer
    /// "host" as connected before it completes, as the other back ends do.
    func connect(host: String, port: Int, completion: @escaping (Result<String, LanError>) -> Void) {
        queue.async {
            guard let endpoint = LanEndpoints.endpoint(host: host, port: port) else {
                completion(.failure(LanError(message: "host / port fehlen")))
                return
            }
            if let running = self.attempt { self.fail(running, reason: "abgebrochen") }
            let connection = NWConnection(to: endpoint, using: LanNetwork.tcpParameters())
            let peer = LanPeer(id: Self.hostPeer, connection: connection, queue: self.queue, events: self.events)
            let attempt = ConnectAttempt(peer: peer, completion: completion)
            self.attempt = attempt
            let timeout = DispatchWorkItem { [weak self] in self?.fail(attempt, reason: "Zeitüberschreitung") }
            attempt.timeout = timeout
            self.queue.asyncAfter(deadline: .now() + Self.connectTimeout, execute: timeout)
            peer.start { [weak self] result in
                guard let self, self.attempt === attempt else { return }
                switch result {
                case .success:
                    self.attempt = nil
                    timeout.cancel()
                    self.client?.close()
                    self.client = peer
                    peer.onClosed = { [weak self] closedPeer in
                        if self?.client === closedPeer { self?.client = nil }
                    }
                    peer.announce()
                    completion(.success(Self.hostPeer))
                case .failure(let error):
                    self.fail(attempt, reason: error.message)
                }
            }
        }
    }

    /// Write bytes to a peer, or to every peer with "all".
    func send(peer: String, data: Data) {
        queue.async {
            if let client = self.client, peer == Self.hostPeer || peer == "all" {
                client.send(data)
            } else {
                self.host?.send(to: peer, data)
            }
        }
    }

    /// Stop hosting, discovery and all connections.
    func close(completion: (() -> Void)? = nil) {
        queue.async {
            self.discovery?.stop()
            self.stopHosting()
            if let running = self.attempt { self.fail(running, reason: "abgebrochen") }
            self.client?.close()
            self.client = nil
            completion?()
        }
    }

    /// The app came back to the foreground: reopen what the system dropped meanwhile.
    func resume() {
        queue.async {
            self.host?.restartIfNeeded()
            self.discovery?.restartIfNeeded()
        }
    }

    private func stopHosting() {
        host?.close()
        host = nil
    }

    private func fail(_ failed: ConnectAttempt, reason: String) {
        guard attempt === failed else { return }
        attempt = nil
        failed.timeout?.cancel()
        failed.peer.close()
        failed.completion(.failure(LanError(message: "Verbindung zum Host fehlgeschlagen: \(reason)")))
    }
}
