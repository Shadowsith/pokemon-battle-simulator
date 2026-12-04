import Foundation
import Network

/// The host's TCP server, published as a Bonjour service: the counterpart of Android's
/// `LanHost` + `LanAdvertiser`. `NWListener` does both. Guests get the peer ids
/// "c1", "c2", … in accept order. Everything runs on the LAN queue.
final class LanHost {
    /// Wait before reopening a listener the system failed (e.g. after the app was suspended).
    private static let restartDelay: TimeInterval = 1

    private let serviceName: String
    private let txt: [String: String]
    private let queue: DispatchQueue
    private weak var events: LanEvents?
    private var listener: NWListener?
    private var peers: [String: LanPeer] = [:]
    private var nextId = 0
    private var closed = false
    /// Answers `start` once: the port, or why the server could not start.
    private var pendingReady: ((Result<Int, LanError>) -> Void)?

    init(serviceName: String, txt: [String: String], queue: DispatchQueue, events: LanEvents?) {
        self.serviceName = serviceName
        self.txt = txt
        self.queue = queue
        self.events = events
    }

    /// Open the server on a free port and publish it. Answers once the listener is ready.
    /// While the user hasn't allowed local network access, the listener waits (and
    /// `denied` is reported); it continues once access is granted.
    func start(ready: @escaping (Result<Int, LanError>) -> Void) {
        pendingReady = ready
        openListener()
    }

    /// Send to one guest, or to every guest with "all".
    func send(to peer: String, _ data: Data) {
        if peer == "all" {
            for p in peers.values { p.send(data) }
        } else {
            peers[peer]?.send(data)
        }
    }

    /// Reopen the listener if the system dropped it while the app was in the background.
    func restartIfNeeded() {
        if !closed && listener == nil { openListener() }
    }

    /// Stop publishing (cancelling the listener sends the Bonjour goodbye) and drop all guests.
    func close() {
        guard !closed else { return }
        closed = true
        listener?.cancel()
        listener = nil
        answerReady(.failure(LanError(message: "Server geschlossen")))
        for p in Array(peers.values) { p.close() }
        peers.removeAll()
    }

    private func openListener() {
        let next: NWListener
        do {
            next = try NWListener(using: LanNetwork.tcpParameters())
        } catch {
            answerReady(.failure(LanError(message: LanNetwork.describe(error))))
            return
        }
        next.service = NWListener.Service(
            name: serviceName,
            type: LanNetwork.serviceType,
            domain: nil,
            txtRecord: NWTXTRecord(txt)
        )
        next.newConnectionHandler = { [weak self] connection in self?.accept(connection) }
        next.stateUpdateHandler = { [weak self, weak next] state in
            guard let self, let next else { return }
            self.handle(state, of: next)
        }
        listener = next
        next.start(queue: queue)
    }

    private func handle(_ state: NWListener.State, of source: NWListener) {
        guard source === listener else { return }
        switch state {
        case .ready:
            events?.onDiscoveryState("ready", reason: nil)
            answerReady(.success(Int(source.port?.rawValue ?? 0)))
        case .waiting(let error):
            if LanNetwork.isPolicyDenied(error) {
                events?.onDiscoveryState("denied", reason: LanNetwork.describe(error))
            }
        case .failed(let error):
            source.cancel()
            listener = nil
            if pendingReady != nil {
                answerReady(.failure(LanError(message: LanNetwork.describe(error))))
                return
            }
            // A running server failed: open a new one under the same name. iOS guests
            // resolve the name again, Android / Electron guests get a new serviceFound.
            queue.asyncAfter(deadline: .now() + Self.restartDelay) { [weak self] in self?.restartIfNeeded() }
        default:
            break
        }
    }

    private func accept(_ connection: NWConnection) {
        guard !closed else {
            connection.cancel()
            return
        }
        nextId += 1
        let id = "c\(nextId)"
        let peer = LanPeer(id: id, connection: connection, queue: queue, events: events)
        peer.onClosed = { [weak self] closedPeer in self?.peers.removeValue(forKey: closedPeer.id) }
        peers[id] = peer
        peer.announce()
        peer.start()
    }

    private func answerReady(_ result: Result<Int, LanError>) {
        guard let ready = pendingReady else { return }
        pendingReady = nil
        ready(result)
    }
}
